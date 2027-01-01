import datetime
from django.test import TestCase
from alltransactions.models import EmployeeTransactions
from alltransactions.serializers import EmployeeTransactionSerializer
from alltransactions.set_bonus import compute_set_summary, calculate_set_bonuses
from allinventory.models import IncentiveProduct
from attendance.date_utils import bs_to_ad
from enterprise.models import Employee, Enterprise
from rest_framework.exceptions import ValidationError

class EmployeeTransactionSerializerTestCase(TestCase):
    def setUp(self):
        # Create an Enterprise instance for testing
        self.enterprise = Enterprise.objects.create(name="Test Enterprise")
        
        # Create two Employee instances linked to the enterprise
        self.employee1 = Employee.objects.create(name="Employee A", due=500, enterprise=self.enterprise, employee_code="E-A")
        self.employee2 = Employee.objects.create(name="Employee B", due=300, enterprise=self.enterprise, employee_code="E-B")
        
        # Common transaction data for tests (using IDs is fine when using the serializer)
        self.transaction_data = {
            'date': datetime.date.today(),
            'employee': self.employee1.id,
            'amount': 200,
            'enterprise': self.enterprise.id,
            'desc': "Initial Transaction"
        }

    def test_create_transaction_updates_due(self):
        """
        Test that when a transaction is created via the serializer,
        the employee's due is updated (reduced by the transaction amount).
        """
        serializer = EmployeeTransactionSerializer(data=self.transaction_data)
        self.assertTrue(serializer.is_valid(), serializer.errors)
        transaction = serializer.save()
        
        # After a 200 amount transaction, employee1's due should be: 500 - 200 = 300
        self.employee1.refresh_from_db()
        self.assertEqual(self.employee1.due, 300)

    def test_create_transaction_with_none_due(self):
        """
        Test creating a transaction for a employee whose due is initially None.
        In that case, due should become negative the transaction amount.
        """
        # Create a employee with a zero initial due value
        employee_no_due = Employee.objects.create(name="Employee C", due=0, enterprise=self.enterprise)
        data = self.transaction_data.copy()
        data['employee'] = employee_no_due.id
        data['amount'] = 150
        data['desc'] = "Transaction for employee with no due"
        
        serializer = EmployeeTransactionSerializer(data=data)
        self.assertTrue(serializer.is_valid(), serializer.errors)
        transaction = serializer.save()
        
        employee_no_due.refresh_from_db()
        # Expected due becomes: -150
        self.assertEqual(employee_no_due.due, -150)

    def test_update_transaction_same_employee(self):
        """
        Test updating a transaction (changing its amount) when the employee remains the same.
        The employee's due should be adjusted accordingly.
        Calculation:
          - On creation via serializer: due becomes 500 - 200 = 300.
          - On update: new due = 300 - new_amount + old_amount.
            For new_amount=250: 300 - 250 + 200 = 250.
        """
        # Create transaction using the serializer
        create_serializer = EmployeeTransactionSerializer(data=self.transaction_data)
        self.assertTrue(create_serializer.is_valid(), create_serializer.errors)
        transaction = create_serializer.save()
        
        self.employee1.refresh_from_db()
        self.assertEqual(self.employee1.due, 300)
    
        update_data = {
            'date': self.transaction_data['date'],
            'employee': self.employee1.pk,  # same employee
            'enterprise': self.enterprise.pk,
            'amount': 250,            # new amount
            'desc': "Updated Transaction"
        }
        update_serializer = EmployeeTransactionSerializer(instance=transaction, data=update_data)
        self.assertTrue(update_serializer.is_valid(), update_serializer.errors)
        update_serializer.save()
    
        self.employee1.refresh_from_db()
        # Expected new due: 300 - 250 + 200 = 250
        self.assertEqual(self.employee1.due, 250)

    def test_update_transaction_change_employee(self):
        """
        Test updating a transaction by changing the associated employee.
        Expected behavior:
          - The original employee's due is increased by the original amount.
          - The new employee's due is decreased by the new amount.
        Calculation:
          - Initially, employee1 due: 500 - 200 = 300.
          - On update:
              old employee (employee1) due becomes: 300 + 200 = 500.
              new employee (employee2) due becomes: 300 - 200 = 100.
        """
        # Create the transaction via the serializer so the create() logic applies.
        create_serializer = EmployeeTransactionSerializer(data=self.transaction_data)
        self.assertTrue(create_serializer.is_valid(), create_serializer.errors)
        transaction = create_serializer.save()
        
        self.employee1.refresh_from_db()
        self.assertEqual(self.employee1.due, 300)
    
        update_data = {
            'date': self.transaction_data['date'],
            'employee': self.employee2.pk,  # change to employee2
            'enterprise': self.enterprise.pk,
            'amount': 200,
            'desc': "Changed Employee Transaction"
        }
        update_serializer = EmployeeTransactionSerializer(instance=transaction, data=update_data)
        self.assertTrue(update_serializer.is_valid(), update_serializer.errors)
        update_serializer.save()
    
        self.employee1.refresh_from_db()
        self.employee2.refresh_from_db()
        # employee1 due should be restored to 500 (300 + 200)
        self.assertEqual(self.employee1.due, 500)
        # employee2 due should be reduced from 300 to 100 (300 - 200)
        self.assertEqual(self.employee2.due, 100)

    def test_update_transaction_to_zero_amount(self):
        """
        Test updating a transaction to zero amount.
        Calculation:
          - Initially, employee1 due: 500 - 200 = 300.
          - On update: new due = 300 - 0 + 200 = 500.
        """
        create_serializer = EmployeeTransactionSerializer(data=self.transaction_data)
        self.assertTrue(create_serializer.is_valid(), create_serializer.errors)
        transaction = create_serializer.save()
    
        self.employee1.refresh_from_db()
        self.assertEqual(self.employee1.due, 300)
    
        update_data = {
            'date': self.transaction_data['date'],
            'employee': self.employee1.pk,
            'enterprise': self.enterprise.pk,
            'amount': 0,
            'desc': "Zero Amount Transaction"
        }
        update_serializer = EmployeeTransactionSerializer(instance=transaction, data=update_data)
        self.assertTrue(update_serializer.is_valid(), update_serializer.errors)
        update_serializer.save()
    
        self.employee1.refresh_from_db()
        self.assertEqual(self.employee1.due, 500)

    def test_update_transaction_with_invalid_employee(self):
        """
        Test that updating a transaction with a non-existent employee id fails validation.
        """
        create_serializer = EmployeeTransactionSerializer(data=self.transaction_data)
        self.assertTrue(create_serializer.is_valid(), create_serializer.errors)
        transaction = create_serializer.save()
    
        update_data = {
            'date': self.transaction_data['date'],
            'employee': 9999,  # Assuming this employee ID does not exist
            'enterprise': self.enterprise.pk,
            'amount': 100,
            'desc': "Invalid Employee Update"
        }
        update_serializer = EmployeeTransactionSerializer(instance=transaction, data=update_data, partial=True)
        self.assertFalse(update_serializer.is_valid())
        self.assertIn('employee', update_serializer.errors)

    def test_delete_transaction(self):
        """
        Test that deleting a transaction restores the employee's due.
        Expected behavior: When a transaction is deleted, the employee's due should be increased by the transaction amount.
        Calculation:
          - Before deletion: employee1 due becomes 500 - 200 = 300.
          - After deletion: employee1 due should become 300 + 200 = 500.
        """
        create_serializer = EmployeeTransactionSerializer(data=self.transaction_data)
        self.assertTrue(create_serializer.is_valid(), create_serializer.errors)
        transaction = create_serializer.save()
    
        self.employee1.refresh_from_db()
        # At creation, employee1 due should be 300
        initial_due = self.employee1.due  # 300
        transaction.delete()
        self.employee1.refresh_from_db()
        self.assertEqual(self.employee1.due, 500)


class EmployeeTransactionSetBonusTestCase(TestCase):
    def setUp(self):
        self.enterprise = Enterprise.objects.create(name="Test Enterprise")
        self.employee = Employee.objects.create(name="Emp A", due=0, enterprise=self.enterprise, employee_code="E001")
        self.employee2 = Employee.objects.create(name="Emp B", due=0, enterprise=self.enterprise, employee_code="E002")
        self.set_product = IncentiveProduct.objects.create(
            name="Product A", rate=100, is_set=True, set_bonus=50, enterprise=self.enterprise
        )
        self.other_set = IncentiveProduct.objects.create(
            name="Product C", rate=80, is_set=True, set_bonus=20, enterprise=self.enterprise
        )
        self.normal_product = IncentiveProduct.objects.create(
            name="Product B", rate=100, is_set=False, enterprise=self.enterprise
        )
        # Fixed BS year for deterministic month bucketing
        self.bs_year = 2080

    def _incentive_data(self, details, amount, tx_date=None, employee=None):
        return {
            'date': tx_date or datetime.date.today(),
            'employee': (employee or self.employee).pk,
            'amount': amount,
            'enterprise': self.enterprise.pk,
            'employee_type': 'incentive',
            'transaction_type': 'Salary Credited',
            'employee_transaction_details': details,
        }

    def _bs_date(self, bs_month, bs_day=1):
        return bs_to_ad(self.bs_year, bs_month, bs_day)

    def test_create_set_product_transaction_does_not_post_bonus(self):
        data = self._incentive_data([
            {'bill_no': '123', 'product': self.set_product.pk, 'quantity': 3, 'rate': 100, 'total': 300},
        ], 300)
        serializer = EmployeeTransactionSerializer(data=data)
        self.assertTrue(serializer.is_valid(), serializer.errors)
        tx = serializer.save()

        # No equivalent set-bonus transaction is posted immediately
        self.assertEqual(tx.bonus_transactions.count(), 0)
        self.assertEqual(EmployeeTransactions.objects.count(), 1)

        self.employee.refresh_from_db()
        self.assertEqual(self.employee.due, 300)

    def test_no_bonus_for_non_set_products(self):
        data = self._incentive_data([
            {'bill_no': '456', 'product': self.normal_product.pk, 'quantity': 1, 'rate': 100, 'total': 100},
        ], 100)
        serializer = EmployeeTransactionSerializer(data=data)
        self.assertTrue(serializer.is_valid(), serializer.errors)
        tx = serializer.save()

        self.assertEqual(tx.bonus_transactions.count(), 0)
        self.employee.refresh_from_db()
        self.assertEqual(self.employee.due, 100)

    def test_delete_parent_does_not_reverse_any_bonus(self):
        data = self._incentive_data([
            {'bill_no': '123', 'product': self.set_product.pk, 'quantity': 3, 'rate': 100, 'total': 300},
        ], 300)
        serializer = EmployeeTransactionSerializer(data=data)
        self.assertTrue(serializer.is_valid(), serializer.errors)
        tx = serializer.save()

        self.employee.refresh_from_db()
        self.assertEqual(self.employee.due, 300)

        tx.delete()
        self.employee.refresh_from_db()
        self.assertEqual(self.employee.due, 0)

    def test_update_details_does_not_post_bonus(self):
        data = self._incentive_data([
            {'bill_no': '123', 'product': self.set_product.pk, 'quantity': 3, 'rate': 100, 'total': 300},
        ], 300)
        serializer = EmployeeTransactionSerializer(data=data)
        self.assertTrue(serializer.is_valid(), serializer.errors)
        tx = serializer.save()

        update_data = self._incentive_data([
            {'bill_no': '999', 'product': self.set_product.pk, 'quantity': 1, 'rate': 100, 'total': 100},
        ], 100)
        update_serializer = EmployeeTransactionSerializer(instance=tx, data=update_data)
        self.assertTrue(update_serializer.is_valid(), update_serializer.errors)
        tx = update_serializer.save()

        self.assertEqual(tx.bonus_transactions.count(), 0)
        self.employee.refresh_from_db()
        self.assertEqual(self.employee.due, 100)

    def test_compute_set_summary_groups_sets_by_bs_month(self):
        # Baisakh: 3 sets => 150 bonus
        serializer = EmployeeTransactionSerializer(data=self._incentive_data(
            [{'bill_no': '1', 'product': self.set_product.pk, 'quantity': 3, 'rate': 100, 'total': 300}],
            300, tx_date=self._bs_date(1, 10),
        ))
        self.assertTrue(serializer.is_valid(), serializer.errors)
        serializer.save()
        # Shrawan (month 4): 2 sets of 50 + 5 sets of 20 => 200 bonus
        serializer = EmployeeTransactionSerializer(data=self._incentive_data(
            [
                {'bill_no': '2', 'product': self.set_product.pk, 'quantity': 2, 'rate': 100, 'total': 200},
                {'bill_no': '3', 'product': self.other_set.pk, 'quantity': 5, 'rate': 80, 'total': 400},
            ],
            600, tx_date=self._bs_date(4, 5),
        ))
        self.assertTrue(serializer.is_valid(), serializer.errors)
        serializer.save()

        summary = compute_set_summary(self.enterprise, bs_year=self.bs_year)
        months = {m['month']: m for m in summary['months']}
        self.assertEqual(len(summary['months']), 12)
        self.assertEqual(months[1]['month_name'], 'Baisakh')
        self.assertEqual(months[1]['total_sets'], 3)
        self.assertEqual(months[1]['total_bonus'], 150)
        self.assertFalse(months[1]['fully_paid'])
        self.assertEqual(months[4]['month_name'], 'Shrawan')
        self.assertEqual(months[4]['total_sets'], 7)
        self.assertEqual(months[4]['total_bonus'], 200)
        # Months without sets
        self.assertEqual(months[2]['total_sets'], 0)
        self.assertFalse(months[2]['has_data'])

    def test_calculate_set_bonuses_posts_one_tx_per_employee_month(self):
        serializer = EmployeeTransactionSerializer(data=self._incentive_data(
            [{'bill_no': '1', 'product': self.set_product.pk, 'quantity': 3, 'rate': 100, 'total': 300}],
            300, tx_date=self._bs_date(1, 10),
        ))
        self.assertTrue(serializer.is_valid(), serializer.errors)
        serializer.save()
        # A different employee in a different month
        serializer = EmployeeTransactionSerializer(data=self._incentive_data(
            [{'bill_no': '2', 'product': self.other_set.pk, 'quantity': 5, 'rate': 80, 'total': 400}],
            400, tx_date=self._bs_date(2, 3), employee=self.employee2,
        ))
        self.assertTrue(serializer.is_valid(), serializer.errors)
        serializer.save()

        created = calculate_set_bonuses(self.enterprise, bs_year=self.bs_year)
        self.assertEqual(len(created), 2)

        baisakh = EmployeeTransactions.objects.get(
            employee=self.employee, set_bonus_bs_year=self.bs_year, set_bonus_bs_month=1
        )
        self.assertEqual(baisakh.desc, 'Set bonus for Baisakh')
        self.assertEqual(baisakh.amount, 150)
        self.assertEqual(baisakh.date, datetime.date.today())
        self.assertEqual(baisakh.transaction_type, 'Salary Credited')
        self.assertEqual(baisakh.employee_type, 'incentive')

        jestha = EmployeeTransactions.objects.get(
            employee=self.employee2, set_bonus_bs_year=self.bs_year, set_bonus_bs_month=2
        )
        self.assertEqual(jestha.desc, 'Set bonus for Jestha')
        self.assertEqual(jestha.amount, 100)

        self.employee.refresh_from_db()
        self.employee2.refresh_from_db()
        self.assertEqual(self.employee.due, 300 + 150)
        self.assertEqual(self.employee2.due, 400 + 100)

        summary = compute_set_summary(self.enterprise, bs_year=self.bs_year)
        months = {m['month']: m for m in summary['months']}
        self.assertTrue(months[1]['fully_paid'])
        self.assertEqual(months[1]['paid_amount'], 150)
        self.assertTrue(months[2]['fully_paid'])

    def test_calculate_set_bonuses_is_idempotent(self):
        serializer = EmployeeTransactionSerializer(data=self._incentive_data(
            [{'bill_no': '1', 'product': self.set_product.pk, 'quantity': 3, 'rate': 100, 'total': 300}],
            300, tx_date=self._bs_date(1, 10),
        ))
        self.assertTrue(serializer.is_valid(), serializer.errors)
        serializer.save()

        first = calculate_set_bonuses(self.enterprise, bs_year=self.bs_year)
        self.assertEqual(len(first), 1)
        second = calculate_set_bonuses(self.enterprise, bs_year=self.bs_year)
        self.assertEqual(len(second), 0)

        self.employee.refresh_from_db()
        self.assertEqual(self.employee.due, 300 + 150)

    def test_legacy_immediate_bonus_is_not_paid_again(self):
        data = self._incentive_data([
            {'bill_no': '1', 'product': self.set_product.pk, 'quantity': 3, 'rate': 100, 'total': 300},
        ], 300, tx_date=self._bs_date(1, 10))
        serializer = EmployeeTransactionSerializer(data=data)
        self.assertTrue(serializer.is_valid(), serializer.errors)
        tx = serializer.save()
        # Simulate a bonus posted by the old immediate-posting flow
        EmployeeTransactions.objects.create(
            date=tx.date,
            employee=self.employee,
            amount=150,
            enterprise=self.enterprise,
            desc="Set bonus for sets - legacy",
            employee_type="incentive",
            transaction_type="Salary Credited",
            bonus_for=tx,
        )

        created = calculate_set_bonuses(self.enterprise, bs_year=self.bs_year)
        self.assertEqual(len(created), 0)
        self.assertFalse(
            EmployeeTransactions.objects.filter(
                set_bonus_bs_year=self.bs_year, set_bonus_bs_month=1
            ).exists()
        )
        summary = compute_set_summary(self.enterprise, bs_year=self.bs_year)
        months = {m['month']: m for m in summary['months']}
        self.assertEqual(months[1]['total_sets'], 0)

    def test_calculate_set_bonuses_can_target_specific_months(self):
        serializer = EmployeeTransactionSerializer(data=self._incentive_data(
            [{'bill_no': '1', 'product': self.set_product.pk, 'quantity': 3, 'rate': 100, 'total': 300}],
            300, tx_date=self._bs_date(1, 10),
        ))
        self.assertTrue(serializer.is_valid(), serializer.errors)
        serializer.save()
        serializer = EmployeeTransactionSerializer(data=self._incentive_data(
            [{'bill_no': '2', 'product': self.set_product.pk, 'quantity': 1, 'rate': 100, 'total': 100}],
            100, tx_date=self._bs_date(4, 5),
        ))
        self.assertTrue(serializer.is_valid(), serializer.errors)
        serializer.save()

        created = calculate_set_bonuses(self.enterprise, bs_year=self.bs_year, months=[1])
        self.assertEqual(len(created), 1)
        self.assertEqual(created[0].set_bonus_bs_month, 1)
        self.assertFalse(
            EmployeeTransactions.objects.filter(set_bonus_bs_year=self.bs_year, set_bonus_bs_month=4).exists()
        )



class NCMSerializerTestCase(TestCase):
    """Tests for NCM and NCMTransaction serializer behavior."""

    def setUp(self):
        self.enterprise = Enterprise.objects.create(name="Test Ent")
        # create an NCM record for enterprise
        from alltransactions.models import NCM
        self.ncm = NCM.objects.create(enterprise=self.enterprise, due=1000)

    def test_ncm_transaction_creation_updates_due(self):
        from alltransactions.serializers import NCMTransactionSerializer

        data = {
            'date': datetime.date.today(),
            'amount': 200,
            'enterprise': self.enterprise.id,
            'ncm': self.ncm.id,
        }
        serializer = NCMTransactionSerializer(data=data)
        self.assertTrue(serializer.is_valid(), serializer.errors)
        tx = serializer.save()
        self.ncm.refresh_from_db()
        # amounts are signed: a positive amount adds to the due
        self.assertEqual(self.ncm.due, 1200)

    def test_ncm_transaction_edit_only_applies_the_difference(self):
        from alltransactions.models import NCM
        from alltransactions.serializers import NCMTransactionSerializer
        from enterprise.models import Branch

        serializer = NCMTransactionSerializer(data={
            'date': datetime.date.today(), 'amount': 200,
            'enterprise': self.enterprise.id, 'ncm': self.ncm.id,
        })
        serializer.is_valid(raise_exception=True)
        tx = serializer.save()
        branch = Branch.objects.create(name="Second", enterprise=self.enterprise)
        branch_ncm = NCM.objects.create(enterprise=self.enterprise, branch=branch, due=0)

        # (edit, due on the original NCM, due on the second branch's NCM)
        for edit, due, branch_due in (
            ({'amount': 300}, 1300, 0),
            ({'desc': 'note'}, 1300, 0),
            ({'amount': -50}, 950, 0),
            ({'branch': branch.id}, 1000, -50),
        ):
            serializer = NCMTransactionSerializer(tx, data=edit, partial=True)
            serializer.is_valid(raise_exception=True)
            tx = serializer.save()
            self.ncm.refresh_from_db()
            branch_ncm.refresh_from_db()
            self.assertEqual((self.ncm.due, branch_ncm.due), (due, branch_due), edit)

    def test_sales_transaction_creates_matching_ncm_tx(self):
        # ensure SalesTransactionSerializer links ncm correctly
        from alltransactions.serializers import SalesTransactionSerializer
        from alltransactions.models import SalesTransaction, NCMTransaction

        # create transaction with is_ncm flag
        payload = {
            'enterprise': self.enterprise.id,
            'date': datetime.date.today(),
            'bill_no': 123,
            'total_amount': 0,
            'sales': [],
            'method': 'cash',
            'is_ncm': True,
            'delivery_charge': 50,
            'cod_amount': 0,
        }
        serializer = SalesTransactionSerializer(data=payload)
        self.assertTrue(serializer.is_valid(), serializer.errors)
        st = serializer.save()
        # a corresponding ncm transaction should exist
        ncm_ts = NCMTransaction.objects.filter(all_sales_transaction=st)
        self.assertTrue(ncm_ts.exists())
        self.ncm.refresh_from_db()
        # due should have been reduced by delivery charge
        self.assertEqual(self.ncm.due, 950)

# class PurcahseTransactionSerializerTestCase(TestCase):
#     def setUp(self):
#         # Create an Enterprise instance for testing
#         self.enterprise = Enterprise.objects.create(name="Test Enterprise")
        
#         # Create two Employee instances linked to the enterprise
#         self.employee1 = Employee.objects.create(name="Employee A", due=500, enterprise=self.enterprise)
#         self.employee2 = Employee.objects.create(name="Employee B", due=300, enterprise=self.enterprise)
        
#         # Common transaction data for tests (using IDs is fine when using the serializer)
#         self.transaction_data = {
#             'date': datetime.date.today(),
#         }