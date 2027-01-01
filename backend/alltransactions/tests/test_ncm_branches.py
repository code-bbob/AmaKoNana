import datetime
from io import StringIO

from django.contrib.auth import get_user_model
from django.core.management import call_command
from django.test import TestCase
from rest_framework.test import APIClient

from alltransactions.models import NCM, NCMTransaction
from alltransactions.serializers import SalesTransactionSerializer
from enterprise.models import Branch, Employee, Enterprise


class NCMBranchTests(TestCase):
    def setUp(self):
        self.enterprise = Enterprise.objects.create(name="Shop")
        self.first, self.second = (
            NCM.objects.create(enterprise=self.enterprise, due=0, branch=Branch.objects.create(
                name=name, enterprise=self.enterprise)) for name in ("First", "Second"))
        user = get_user_model().objects.create_user("a@example.com", "Admin", "pw")
        Employee.objects.create(name="Admin", employee_code="A", role="Admin", user=user,
                                enterprise=self.enterprise)
        self.client = APIClient()
        self.client.force_authenticate(user)

    def add(self, branch_id, amount=200):
        return self.client.post("/alltransaction/ncmtransaction/", {
            "date": datetime.date.today(), "amount": amount, "branch": branch_id}, format="json")

    def dues(self):
        self.first.refresh_from_db()
        self.second.refresh_from_db()
        return self.first.due, self.second.due

    def test_add_and_delete_use_the_same_branch_account(self):
        response = self.add(self.second.branch_id)
        self.assertEqual(response.status_code, 201)
        self.assertEqual(response.data["ncm"], self.second.id)
        self.assertEqual(self.dues(), (0, 200))
        self.client.delete(f"/alltransaction/ncmtransaction/{response.data['id']}/")
        self.assertEqual(self.dues(), (0, 0))

    def test_branch_without_account_is_rejected(self):
        branch = Branch.objects.create(name="Third", enterprise=self.enterprise)
        self.assertEqual(self.add(branch.id).status_code, 400)
        self.assertFalse(NCMTransaction.objects.exists())

    def test_sale_changed_to_ncm_links_to_its_branch(self):
        serializer = SalesTransactionSerializer(data={
            "enterprise": self.enterprise.id, "branch": self.second.branch_id, "date": datetime.date.today(),
            "bill_no": 1, "total_amount": 0, "sales": [], "method": "cash"})
        serializer.is_valid(raise_exception=True)
        sale = serializer.save()
        serializer = SalesTransactionSerializer(
            sale, data={"is_ncm": True, "cod_amount": 100, "delivery_charge": 10}, partial=True)
        serializer.is_valid(raise_exception=True)
        serializer.save()
        self.assertEqual(NCMTransaction.objects.get().ncm, self.second)
        self.assertEqual(self.dues(), (0, 90))

    def test_check_reports_wrong_dues_and_links_without_changing_them(self):
        self.add(self.first.branch_id)
        self.add(self.second.branch_id)
        NCMTransaction.objects.filter(ncm=self.second).update(ncm=self.first)
        NCM.objects.filter(pk=self.second.pk).update(due=500)
        out = StringIO()
        call_command("check_ncm_dues", stdout=out)
        first, second = out.getvalue().strip().splitlines()
        self.assertIn("| OK | wrongly linked: 0", first)
        self.assertIn("| OFF BY +300.00 | wrongly linked: 1", second)
        self.assertEqual(self.dues(), (200, 500))
