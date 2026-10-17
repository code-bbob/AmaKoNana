"""Monthly set tracking and batch set-bonus calculation.

Sets produced via employee incentive transactions are recorded as detail
lines (product.is_set). Instead of posting an equivalent set-bonus
transaction immediately, the bonuses are aggregated per employee per
Bikram Sambat (BS) month and paid in bulk via ``calculate_set_bonuses``.
"""
from datetime import date

from django.db import transaction as db_transaction
from django.db.models import Prefetch

from attendance.date_utils import ad_to_bs, bs_to_ad, get_nepali_month_days
from enterprise.models import Employee

from .models import EmployeeTransactionDetail, EmployeeTransactions

BS_MONTH_NAMES = [
    "Baisakh", "Jestha", "Ashadh", "Shrawan", "Bhadra", "Ashwin",
    "Kartik", "Mangsir", "Poush", "Magh", "Falgun", "Chaitra",
]


def month_name(bs_month):
    return BS_MONTH_NAMES[bs_month - 1]


def current_bs_year():
    return ad_to_bs(date.today())[0]


def _bs_year_date_range(bs_year):
    start = bs_to_ad(bs_year, 1, 1)
    end = bs_to_ad(bs_year, 12, get_nepali_month_days(bs_year, 12))
    return start, end


def _base_queryset(bs_year, branch=None, employee_pk=None):
    start, end = _bs_year_date_range(bs_year)
    qs = (
        EmployeeTransactions.objects.filter(date__gte=start, date__lte=end)
        # Exclude already generated monthly set-bonus payouts
        .filter(set_bonus_bs_year__isnull=True)
        # Exclude transactions whose sets were already paid under the legacy
        # immediate-posting flow (they have a linked bonus transaction)
        .exclude(bonus_transactions__isnull=False)
        .select_related("employee", "branch")
        .prefetch_related(
            Prefetch(
                "employee_transaction_details",
                queryset=EmployeeTransactionDetail.objects.select_related("product"),
            )
        )
    )
    if branch:
        qs = qs.filter(branch=branch)
    if employee_pk:
        qs = qs.filter(employee_id=employee_pk)
    return qs


def _aggregate_sets(bs_year, branch=None, employee_pk=None):
    """Aggregate sets produced per BS month per employee.

    Returns {(bs_month, employee_id): {"sets": int, "bonus": float}}.
    """
    aggregation = {}
    for tx in _base_queryset(bs_year, branch=branch, employee_pk=employee_pk):
        _, bs_month, _ = ad_to_bs(tx.date)
        for detail in tx.employee_transaction_details.all():
            product = detail.product
            if not (product and product.is_set and (product.set_bonus or 0)):
                continue
            key = (bs_month, tx.employee_id)
            entry = aggregation.setdefault(key, {"sets": 0, "bonus": 0.0})
            entry["sets"] += detail.quantity or 0
            entry["bonus"] += float(product.set_bonus) * (detail.quantity or 0)
    return aggregation


def _paid_set_bonuses(bs_year, branch=None, employee_pk=None):
    """Set-bonus payouts already generated for the given BS year.

    Returns {(bs_month, employee_id): [amount, ...]}.
    """
    qs = EmployeeTransactions.objects.filter(
        set_bonus_bs_year=bs_year, set_bonus_bs_month__isnull=False
    )
    if branch:
        qs = qs.filter(branch=branch)
    if employee_pk:
        qs = qs.filter(employee_id=employee_pk)
    paid = {}
    for tx in qs.only("set_bonus_bs_month", "employee_id", "amount"):
        paid.setdefault((tx.set_bonus_bs_month, tx.employee_id), []).append(tx.amount or 0)
    return paid


def compute_set_summary(enterprise, bs_year=None, branch=None, employee_pk=None):
    """Sets produced and bonus status for each BS month (Baisakh..Chaitra)."""
    bs_year = int(bs_year) if bs_year else current_bs_year()
    aggregation = _aggregate_sets(bs_year, branch=branch, employee_pk=employee_pk)
    paid = _paid_set_bonuses(bs_year, branch=branch, employee_pk=employee_pk)

    employee_ids = {emp_id for _, emp_id in aggregation} | {emp_id for _, emp_id in paid}
    employees = {
        emp.id: emp.name
        for emp in Employee.objects.filter(id__in=employee_ids, enterprise=enterprise)
    }

    months = []
    for bs_month in range(1, 13):
        rows = []
        for (month, emp_id), amounts in paid.items():
            if month != bs_month:
                continue
            agg = aggregation.get((month, emp_id), {"sets": 0, "bonus": 0.0})
            rows.append({
                "employee_id": emp_id,
                "employee_name": employees.get(emp_id, f"Employee #{emp_id}"),
                "sets": agg["sets"],
                "bonus": round(agg["bonus"], 2),
                "paid": True,
                "paid_amount": round(sum(amounts), 2),
            })
        for (month, emp_id), agg in aggregation.items():
            if month != bs_month or emp_id in {r["employee_id"] for r in rows}:
                continue
            rows.append({
                "employee_id": emp_id,
                "employee_name": employees.get(emp_id, f"Employee #{emp_id}"),
                "sets": agg["sets"],
                "bonus": round(agg["bonus"], 2),
                "paid": False,
                "paid_amount": None,
            })
        rows.sort(key=lambda r: r["employee_name"])
        months.append({
            "month": bs_month,
            "month_name": month_name(bs_month),
            "total_sets": sum(r["sets"] for r in rows),
            "total_bonus": round(sum(r["bonus"] for r in rows), 2),
            "paid_amount": round(sum(r["paid_amount"] or 0 for r in rows), 2),
            "unpaid_bonus": round(sum(r["bonus"] for r in rows if not r["paid"]), 2),
            "fully_paid": bool(rows) and all(r["paid"] for r in rows),
            "has_data": bool(rows),
            "employees": rows,
        })

    return {
        "bs_year": bs_year,
        "months": months,
    }


@db_transaction.atomic
def calculate_set_bonuses(enterprise, bs_year=None, branch=None, employee_pk=None, months=None):
    """Post one set-bonus transaction per employee per unpaid BS month.

    The payout transaction is dated today regardless of which month the
    sets were produced in, with a description like "Set bonus for Baisakh".
    """
    bs_year = int(bs_year) if bs_year else current_bs_year()
    wanted = set(int(m) for m in months) if months else set(range(1, 13))

    aggregation = _aggregate_sets(bs_year, branch=branch, employee_pk=employee_pk)
    paid = _paid_set_bonuses(bs_year, branch=branch, employee_pk=employee_pk)

    today = date.today()
    created = []

    # Group unpaid bonuses by employee so each employee is locked once
    by_employee = {}
    for (bs_month, emp_id), agg in aggregation.items():
        if bs_month not in wanted or agg["bonus"] <= 0:
            continue
        if (bs_month, emp_id) in paid:
            continue
        by_employee.setdefault(emp_id, {})[bs_month] = agg

    for emp_id, month_map in by_employee.items():
        employee = Employee.objects.select_for_update().get(id=emp_id)
        for bs_month, agg in sorted(month_map.items()):
            # Re-check under lock to avoid duplicate payouts on concurrent runs
            if EmployeeTransactions.objects.filter(
                employee_id=emp_id, set_bonus_bs_year=bs_year, set_bonus_bs_month=bs_month
            ).exists():
                continue
            bonus_tx = EmployeeTransactions.objects.create(
                date=today,
                employee=employee,
                amount=round(agg["bonus"], 2),
                enterprise=enterprise,
                branch=employee.branch_id,
                desc=f"Set bonus for {month_name(bs_month)}",
                employee_type="incentive",
                transaction_type="Salary Credited",
                set_bonus_bs_year=bs_year,
                set_bonus_bs_month=bs_month,
            )
            employee.due = (employee.due or 0) + (bonus_tx.amount or 0)
            employee.save()
            created.append(bonus_tx)

    return created
