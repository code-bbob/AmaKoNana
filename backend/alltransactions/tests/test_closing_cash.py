from datetime import datetime, timedelta, timezone as dt_timezone
from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.test import TestCase
from django.utils import timezone
from rest_framework.test import APIClient

from alltransactions.models import ClosingCash, Expenses, SalesTransaction, Withdrawal
from enterprise.models import Branch, Employee, Enterprise


class ClosingCashTestBase(TestCase):
    def setUp(self):
        self.enterprise = Enterprise.objects.create(name="Shop")
        self.branch = Branch.objects.create(name="Main", enterprise=self.enterprise)
        self.today = timezone.localdate()
        self.yesterday = self.today - timedelta(days=1)
        self.url = f"/alltransaction/closing-cash/yesterday/branch/{self.branch.id}/"
        self.admin = self.client_for("Admin")

        self.close(3, 1000)
        self.sale(2, 50)
        self.sale(1, 500)
        Expenses.objects.create(date=self.yesterday, enterprise=self.enterprise,
                                branch=self.branch, amount=100, method="cash")
        Withdrawal.objects.create(date=self.yesterday, enterprise=self.enterprise,
                                  branch=self.branch, amount=200)
        self.sale(0, 9999)

    def client_for(self, role, enterprise=None):
        user = get_user_model().objects.create_user(f"{role}{enterprise}@example.com", role, "pw")
        Employee.objects.create(name=role, employee_code=role, role=role, user=user,
                                enterprise=enterprise or self.enterprise, branch=None)
        client = APIClient()
        client.force_authenticate(user)
        return client

    def close(self, days_ago, amount):
        cash = ClosingCash.objects.create(enterprise=self.enterprise, branch=self.branch, amount=amount)
        ClosingCash.objects.filter(pk=cash.pk).update(date=self.today - timedelta(days=days_ago))

    def sale(self, days_ago, amount):
        SalesTransaction.objects.create(
            date=self.today - timedelta(days=days_ago), enterprise=self.enterprise, branch=self.branch,
            bill_no=1, method="cash", cash_amount=amount, amount_paid=amount)


class YesterdayClosingCashTests(ClosingCashTestBase):
    def test_approves_yesterday_without_todays_transactions(self):
        # 1000 + 50 + 500 - 100 - 200, including the unapproved day before
        preview = self.admin.get(self.url)
        self.assertEqual(preview.data["amount"], 1250)
        self.assertFalse(preview.data["approved"])

        response = self.admin.post(self.url)
        self.assertEqual(response.status_code, 201)
        cash = ClosingCash.objects.get(date=self.yesterday)
        self.assertEqual(cash.amount, 1250)
        self.assertFalse(ClosingCash.objects.filter(date=self.today).exists())
        self.assertTrue(self.admin.get(self.url).data["approved"])

        report = self.admin.get(
            f"/alltransaction/income-expense-report/branch/{self.branch.id}/",
            {"start_date": self.today, "end_date": self.today})
        self.assertEqual(report.data["previous_closing_cash"], 1250)
        self.assertEqual([t["date"] for t in report.data["transactions"]], [self.today])
        self.assertEqual(report.data["net_cash_in_hand"], 11249)

    def test_second_approval_is_rejected(self):
        self.admin.post(self.url)
        self.assertEqual(self.admin.post(self.url).status_code, 409)
        self.assertEqual(ClosingCash.objects.filter(date=self.yesterday).count(), 1)

    def test_non_admins_are_forbidden(self):
        for role in ("Manager", "Employee"):
            client = self.client_for(role)
            self.assertEqual(client.get(self.url).status_code, 403)
            self.assertEqual(client.post(self.url).status_code, 403)
        self.assertFalse(ClosingCash.objects.filter(date=self.yesterday).exists())

    def test_other_enterprise_branch_is_not_found(self):
        other = self.client_for("Admin", Enterprise.objects.create(name="Other"))
        self.assertEqual(other.post(self.url).status_code, 404)


class TodayClosingCashTests(ClosingCashTestBase):
    today_url = "/alltransaction/closing-cash/"

    def test_only_admins_can_approve_today(self):
        payload = {"branch": self.branch.id, "amount": 5}
        for role in ("Manager", "Employee"):
            self.assertEqual(self.client_for(role).post(self.today_url, payload).status_code, 403)
        self.assertFalse(ClosingCash.objects.filter(date=self.today).exists())
        self.assertEqual(self.admin.post(self.today_url, payload).status_code, 201)
        self.assertEqual(len(self.admin.get(self.today_url, {"branch": self.branch.id}).data), 1)

    def test_report_uses_nepal_date_after_midnight(self):
        # 20:00 UTC on the 9th is 01:45 on the 10th in Nepal
        now = datetime(2026, 3, 9, 20, 0, tzinfo=dt_timezone.utc)
        for day in (9, 10):
            SalesTransaction.objects.create(
                date=datetime(2026, 3, day).date(), enterprise=self.enterprise, branch=self.branch,
                bill_no=day, method="cash", cash_amount=day, amount_paid=day)
        with patch("django.utils.timezone.now", return_value=now):
            report = self.admin.get(
                f"/alltransaction/income-expense-report/branch/{self.branch.id}/")
        self.assertEqual([t["bill_no"] for t in report.data["transactions"]], [10])
