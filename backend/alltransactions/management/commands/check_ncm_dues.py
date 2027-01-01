from django.core.management.base import BaseCommand
from django.db.models import Q, Sum

from alltransactions.models import NCM, NCMTransaction


class Command(BaseCommand):
    help = "Compare each NCM account's due with the total of its branch's transactions. Changes nothing."

    def handle(self, *args, **options):
        for ncm in NCM.objects.select_related('enterprise', 'branch').order_by('id'):
            transactions = NCMTransaction.objects.filter(enterprise=ncm.enterprise, branch=ncm.branch)
            total = transactions.aggregate(total=Sum('amount'))['total'] or 0
            due = ncm.due or 0
            difference = round(due - total, 2)
            # Linked to another branch's account, so deleting one changes the wrong due
            wrong_link = transactions.filter(Q(ncm__isnull=True) | ~Q(ncm=ncm)).count()
            self.stdout.write(
                f"NCM {ncm.id} | {ncm.enterprise.name} / {ncm.branch.name if ncm.branch else 'no branch'} | "
                f"due {due:.2f} | transactions {total:.2f} | "
                f"{'OK' if not difference else f'OFF BY {difference:+.2f}'} | wrongly linked: {wrong_link}"
            )
