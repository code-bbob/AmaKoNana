from django.db import models
from allinventory.models import Brand
from enterprise.models import Enterprise,Branch
from django.db import transaction

class Vendor(models.Model):
    name = models.CharField(max_length=255)
    phone_number = models.CharField(max_length=10,null=True,blank=True)
    # brand = models.ForeignKey(Brand, on_delete=models.CASCADE)
    branch = models.ForeignKey(Branch, on_delete=models.CASCADE, null=True, blank=True)
    due = models.FloatField(null=True,blank=True)
    enterprise = models.ForeignKey(Enterprise, on_delete=models.CASCADE,related_name='all_vendor')

    def __str__(self):
        return self.name

class PurchaseTransaction(models.Model):
    vendor = models.ForeignKey(Vendor, on_delete=models.CASCADE, null=True, blank=True)
    enterprise = models.ForeignKey(Enterprise, on_delete=models.CASCADE,related_name='all_purchase_transaction')
    branch = models.ForeignKey(Branch,related_name='purchase_transaction',on_delete=models.CASCADE, null=True, blank=True)
    bill_no = models.CharField(max_length=20)
    total_amount = models.FloatField(null=True,blank=True)
    date = models.DateField()
    method = models.CharField(max_length=20,choices=(('cash','Cash'),('credit','Credit'),('cheque','Cheque'),('transfer','transfer')),default='credit')
    cheque_number = models.CharField(max_length=10,null=True,blank=True)
    cashout_date = models.DateField(null=True)
    employee = models.ForeignKey('enterprise.Employee', on_delete=models.SET_NULL, null=True, blank=True)
    def __str__(self):
        return self.vendor.name if self.vendor else f"Purchase Transaction {self.pk}"
    
    def calculate_total_amount(self):
        total = sum(purchase.total_price for purchase in self.purchase.all())
        self.total_amount = total
        self.save()
        return self.total_amount
    
    def save(self, *args, **kwargs):
        if self.pk is None:
            super().save(*args, **kwargs)
        
        # Now the instance is saved, we can safely filter related Items
        #print("Calculating quantity......................")
        self.total_amount = Purchase.objects.filter(purchase_transaction=self).aggregate(models.Sum('total_price'))['total_price__sum']

        # Call save again to update the quantity field
        super().save()

class PurchaseReturn(models.Model):
    date = models.DateField(auto_now_add=True)
    enterprise = models.ForeignKey(Enterprise, on_delete=models.CASCADE,related_name='all_purchase_return')
    branch = models.ForeignKey(Branch,related_name='purchase_return',on_delete=models.CASCADE, null=True, blank=True)
    purchase_transaction = models.ForeignKey(PurchaseTransaction, on_delete=models.CASCADE,related_name='purchase_return')
    
class Purchase(models.Model):
    # vendor = models.ForeignKey(Vendor, on_delete=models.CASCADE)
    product = models.ForeignKey('allinventory.Product', on_delete=models.CASCADE)
    quantity = models.IntegerField()
    unit_price = models.FloatField()
    total_price = models.FloatField(blank=True,null=True)
    purchase_transaction = models.ForeignKey(PurchaseTransaction, on_delete=models.CASCADE,related_name='purchase')
    returned = models.BooleanField(default=False)
    purchase_return = models.ForeignKey(
        PurchaseReturn,
        on_delete=models.SET_NULL,   # or CASCADE
        null=True,
        blank=True,
        related_name='purchases'
    )
    returned_quantity = models.IntegerField(null=True, blank=True, default=0)

    
    def __str__(self):
        return self.product.name
    
    def save(self, *args, **kwargs):
        if self.pk is None:
            super().save(*args, **kwargs)
        
        # Now the instance is saved, we can safely filter related Items
        #print("Calculating quantity......................")
        self.total_price = self.quantity * self.unit_price 

        # Call save again to update the quantity field
        super().save()

class SalesTransaction(models.Model):
    enterprise = models.ForeignKey(Enterprise, on_delete=models.CASCADE,related_name='all_sales_transaction')
    name = models.CharField(max_length=255,null=True,blank=True)
    phone_number = models.CharField(max_length=10,null=True,blank=True)
    total_amount = models.FloatField(null=True,blank=True)
    date = models.DateField()
    bill_no = models.IntegerField()
    branch = models.ForeignKey(Branch,related_name='sales_transaction',on_delete=models.CASCADE, null=True, blank=True)
    subtotal = models.FloatField(null=True,blank=True)
    method = models.CharField(max_length=20,choices=(('cash','cash'),('fonepay','fonepay'),('online','online'),('card','card'),('credit','credit'),('mixed','mixed'),('transfer','transfer'), ('loyalty','loyalty')),default='cash')
    cash_amount = models.FloatField(null=True,blank=True,default=0)
    online_amount = models.FloatField(null=True,blank=True,default=0)
    card_amount = models.FloatField(null=True,blank=True,default=0)
    fonepay_amount = models.FloatField(null=True,blank=True,default=0)
    debtor = models.ForeignKey('Debtor', on_delete=models.CASCADE, null=True, blank=True, related_name='all_sales_transaction')
    credited_amount = models.FloatField(null=True,blank=True,default=0)
    amount_paid = models.FloatField(null=True,blank=True,default=0)
    employee = models.ForeignKey('enterprise.Employee', on_delete=models.SET_NULL, null=True, blank=True)
    cod_amount = models.FloatField(null=True,blank=True,default=0)
    delivery_charge = models.FloatField(null=True,blank=True,default=0)
    is_ncm = models.BooleanField(default=False)
    prepaid = models.BooleanField(default=False)
    is_sale_exchange = models.BooleanField(default=False)
    exchange_previous_balance = models.FloatField(null=True, blank=True, default=0)
    exchange_exceeded_amount = models.FloatField(null=True, blank=True, default=0)
    hidden = models.BooleanField(default=False)
    remark = models.TextField(null=True, blank=True)
    
    def __str__(self):
        return f"Sales Transaction {self.pk} of {self.enterprise.name}"
    
    def calculate_total_amount(self):
        total = sum((sales.unit_price * sales.quantity - sales.discount) for sales in self.sales.all())
        self.total_amount = total
        self.save()
        return self.total_amount
    
    def save(self, *args, **kwargs):
        if self.pk is None:
            super().save(*args, **kwargs)
        super().save()


class SalesReturn(models.Model):
    date = models.DateField(auto_now_add=True)
    enterprise = models.ForeignKey(Enterprise, on_delete=models.CASCADE,related_name='sales_return')
    branch = models.ForeignKey(Branch,related_name='sales_return',on_delete=models.CASCADE, null=True, blank=True)
    sales_transaction = models.ForeignKey(SalesTransaction, on_delete=models.CASCADE,related_name='sales_return')
    
class Sales(models.Model):
    product = models.ForeignKey('allinventory.Product', on_delete=models.CASCADE)
    quantity = models.IntegerField()
    unit_price = models.FloatField()
    total_price = models.FloatField(null=True,blank=True)
    discount = models.FloatField(default=0)
    sales_transaction = models.ForeignKey(SalesTransaction, on_delete=models.CASCADE,related_name='sales')
    returned = models.BooleanField(default=False)
    sales_return = models.ForeignKey(
        SalesReturn,
        on_delete=models.SET_NULL,   # or CASCADE
        null=True,
        blank=True,
        related_name='sales'
    )
    returned_quantity = models.IntegerField(null=True, blank=True, default=0)
    
    def __str__(self):
        return self.product.name
    
    def save(self, *args, **kwargs):
        if self.pk is None:
            super().save(*args, **kwargs)
        
        # Now the instance is saved, we can safely filter related Items
        #print("Calculating quantity......................")
        self.total_price = self.quantity * self.unit_price - self.discount

        # Call save again to update the quantity field
        super().save()

class VendorTransactions(models.Model):

    date = models.DateField()
    vendor = models.ForeignKey(Vendor, on_delete=models.CASCADE,related_name='allvendors')
    amount = models.FloatField(null=True,blank=True)
    method = models.CharField(max_length=20,choices=(('cash','Cash'),('credit','Credit'),('cheque','Cheque')),default='cash')
    cheque_number = models.CharField(max_length=255,null=True,blank=True)
    cashout_date = models.DateField(null=True)
    enterprise = models.ForeignKey('enterprise.Enterprise', on_delete=models.CASCADE,related_name='all_vendor_transactions')
    desc = models.CharField(max_length=1000,null=True,blank=True)
    branch = models.ForeignKey('enterprise.Branch', on_delete=models.CASCADE, null=True, blank=True)
    purchase_transaction = models.ForeignKey(PurchaseTransaction, on_delete=models.CASCADE,related_name="vendor_transaction",null=True,blank=True)
    base = models.BooleanField(default=False)
    type = models.CharField(max_length=20,choices=(('base','base'),('return','return'),('payment','payment')),default='base')
    # due = models.FloatField(null=True,blank=True,default=0)
    bill_no = models.CharField(max_length=20, null=True, blank=True)
    def __str__(self):
        return f"Vendor Transaction {self.pk} of {self.vendor.name}"
    
    @transaction.atomic
    def delete(self, *args, **kwargs):
        self.vendor.due = self.vendor.due + self.amount if self.vendor.due is not None else self.amount
        self.vendor.save() 
        super().delete(*args, **kwargs)


#
# class Employee(models.Model):
#     name = models.CharField(max_length=255)
#     phone_number = models.CharField(max_length=10,null=True,blank=True)
#     due = models.FloatField(null=True,blank=True,default=0)
#     enterprise = models.ForeignKey(Enterprise, on_delete=models.CASCADE,related_name='employee')
#     branch = models.ForeignKey('enterprise.Branch', on_delete=models.CASCADE, null=True, blank=True)
#
#     def __str__(self):
#         return self.name
    

#
class EmployeeTransactions(models.Model):

    date = models.DateField()
    employee = models.ForeignKey('enterprise.Employee', on_delete=models.CASCADE,related_name='employee_transaction')
    amount = models.FloatField(null=True,blank=True)
    enterprise = models.ForeignKey('enterprise.Enterprise', on_delete=models.CASCADE,related_name='all_employee_transactions')
    branch = models.ForeignKey('enterprise.Branch', on_delete=models.CASCADE, null=True, blank=True)
    desc = models.CharField(max_length=255, null=True, blank=True)
    employee_type = models.CharField(max_length=20,choices=(('incentive','Incentive'),('salary','Salary')),default='payment')
    transaction_type = models.CharField(max_length=20,choices=(('Salary Credited','Salary Credited'),('Payment','Payment'), ('Daily Wage','Daily Wage')),default='Payment')
    bonus_for = models.ForeignKey('self', on_delete=models.CASCADE, related_name='bonus_transactions', null=True, blank=True)
    set_bonus_bs_year = models.IntegerField(null=True, blank=True)
    set_bonus_bs_month = models.IntegerField(null=True, blank=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(
                fields=['employee', 'set_bonus_bs_year', 'set_bonus_bs_month'],
                condition=models.Q(set_bonus_bs_year__isnull=False),
                name='unique_employee_monthly_set_bonus',
            )
        ]

    def __str__(self):
        return f"Employee Transaction {self.pk} of {self.employee.name}"
    
    @transaction.atomic
    def delete(self, *args, **kwargs):
        # Reverse employee due for this transaction and any auto-posted set-bonus transactions linked to it
        bonus_amount = sum(bonus.amount or 0 for bonus in self.bonus_transactions.all())
        total = (self.amount or 0) + bonus_amount
        self.employee.refresh_from_db()
        self.employee.due = (self.employee.due or 0) - total
        self.employee.save()
        super().delete(*args, **kwargs)

class EmployeeTransactionDetail(models.Model):
    employee_transaction = models.ForeignKey(EmployeeTransactions, on_delete=models.CASCADE,related_name='employee_transaction_details')
    bill_no = models.CharField(max_length=20, null=True, blank=True)
    quantity = models.IntegerField()
    rate = models.FloatField()
    total = models.FloatField(null=True,blank=True)
    product = models.ForeignKey('allinventory.IncentiveProduct', on_delete=models.CASCADE, null=True, blank=True) 
    def __str__(self):
        return f"Employee Transaction Detail {self.pk} of {self.employee_transaction.employee.name}"

class Customer(models.Model):
    name = models.CharField(max_length=255, blank=True, default="")
    phone_number = models.CharField(primary_key=True,max_length=10,blank=True)
    total_spent = models.FloatField(null=True,blank=True,default=0)
    enterprise = models.ForeignKey(Enterprise, on_delete=models.CASCADE,related_name='customers')
    loyalty_points = models.FloatField(null=True, blank=True, default=0)

    def __str__(self):
        return self.name or self.phone_number

class Debtor(models.Model):
    name = models.CharField(max_length=255)
    phone_number = models.CharField(max_length=10,blank=True)
    due = models.FloatField(null=True,blank=True,default=0)
    enterprise = models.ForeignKey(Enterprise, on_delete=models.CASCADE,related_name='debtors')
    branch = models.ForeignKey(Branch, on_delete=models.CASCADE, null=True, blank=True)

    def __str__(self):
        return self.name
    
class DebtorTransaction(models.Model):
    date = models.DateField()
    debtor = models.ForeignKey(Debtor, on_delete=models.CASCADE,related_name='debtor_transaction')
    amount = models.FloatField(null=True,blank=True)
    method = models.CharField(max_length=20,choices=(('cash','Cash'),('credit','Credit'),('cheque','Cheque')),default='cash')
    cheque_number = models.CharField(max_length=255,null=True,blank=True)
    cashout_date = models.DateField(null=True)
    enterprise = models.ForeignKey('enterprise.Enterprise', on_delete=models.CASCADE,related_name='all_debtor_transactions')
    branch = models.ForeignKey('enterprise.Branch', on_delete=models.CASCADE, null=True, blank=True)
    # base = models.BooleanField(default=False)
    type = models.CharField(max_length=20,choices=(('base','base'),('return','return'),('payment','payment')),default='base')
    all_sales_transaction = models.ForeignKey(SalesTransaction, on_delete=models.CASCADE,related_name="all_debtor_transaction",null=True,blank=True)
    desc = models.CharField(max_length=255, null=True, blank=True)
    inventory = models.CharField(max_length=20, choices=(('all','all'),('phone','phone')), null=True, blank=True)
    due = models.FloatField(null=True, blank=True, default=0)
    
    def __str__(self):
        return f"Debtor Transaction {self.pk} of {self.debtor.name}"
    
    @transaction.atomic
    def delete(self, *args, **kwargs):
        self.debtor.due = self.debtor.due + self.amount if self.debtor.due is not None else self.amount
        self.debtor.save() 
        super().delete(*args, **kwargs)



class Expenses(models.Model):
    date = models.DateField()
    enterprise = models.ForeignKey(Enterprise, on_delete=models.CASCADE,related_name='all_expenses')
    branch = models.ForeignKey(Branch, on_delete=models.CASCADE, null=True, blank=True)
    amount = models.FloatField(null=True,blank=True)
    method = models.CharField(max_length=20,choices=(('cash','Cash'),('card','Card'),('online','Online')),default='cash')
    cheque_number = models.CharField(max_length=255,null=True,blank=True)
    cashout_date = models.DateField(null=True)
    desc = models.CharField(max_length=1000,null=True,blank=True)
    employee = models.ForeignKey('enterprise.Employee', on_delete=models.SET_NULL, null=True, blank=True)
    type = models.CharField(max_length=50, null=True, blank=True)
    sales_return = models.ForeignKey('SalesReturn', on_delete=models.SET_NULL, null=True, blank=True)

    def __str__(self):
        return f"Expense {self.pk} of {self.enterprise.name}"


class Withdrawal(models.Model):
    date = models.DateField()
    enterprise = models.ForeignKey(Enterprise, on_delete=models.CASCADE,related_name='all_withdrawals')
    branch = models.ForeignKey(Branch, on_delete=models.CASCADE, null=True, blank=True)
    amount = models.FloatField(null=True,blank=True)
    description = models.TextField(null=True,blank=True)
    # method = models.CharField(max_length=20,choices=(('cash','Cash'),('cheque','Cheque'),('transfer','Transfer')),default='cash')
    # cheque_number = models.CharField(max_length=255,null=True,blank=True)
    # cashout_date = models.DateField(null=True)
    # desc = models.CharField(max_length=1000,null=True,blank=True)
    employee = models.ForeignKey('enterprise.Employee', on_delete=models.SET_NULL, null=True, blank=True)

    def __str__(self):
        return f"Withdrawal of amount {self.amount} at branch {self.branch.name} of {self.enterprise.name}"

class ClosingCash(models.Model):
    date = models.DateField(auto_now_add=True)
    enterprise = models.ForeignKey(Enterprise, on_delete=models.CASCADE,related_name='all_cash_in_hand')
    branch = models.ForeignKey(Branch, on_delete=models.CASCADE, null=True, blank=True)
    amount = models.FloatField(null=True,blank=True)

    def __str__(self):
        return f"Closing cash at branch {self.branch.name} of {self.enterprise.name}"



class NCM(models.Model):
    enterprise = models.ForeignKey(Enterprise, on_delete=models.CASCADE,related_name='ncm')
    branch = models.ForeignKey(Branch, on_delete=models.CASCADE, null=True, blank=True)
    due = models.FloatField(null=True,blank=True)

    
class NCMTransaction(models.Model):
    date = models.DateField()
    enterprise = models.ForeignKey(Enterprise, on_delete=models.CASCADE,related_name='all_ncm_payments')
    branch = models.ForeignKey(Branch, on_delete=models.CASCADE, null=True, blank=True)
    amount = models.FloatField(null=True,blank=True)
    desc = models.CharField(max_length=1000,null=True,blank=True)
    all_sales_transaction = models.ForeignKey(SalesTransaction, on_delete=models.CASCADE,related_name="all_ncm_transaction",null=True,blank=True)
    ncm = models.ForeignKey(NCM, on_delete=models.CASCADE, related_name='ncm_transactions', null=True, blank=True)

    def __str__(self):
        return f"NCM Transaction {self.pk} of {self.enterprise.name}: branch {self.branch.name} - amount {self.amount}"

    @transaction.atomic
    def delete(self, *args, **kwargs):
        if self.ncm:
            self.ncm.due = self.ncm.due - self.amount if self.ncm.due is not None else -self.amount
            self.ncm.save() 
        super().delete(*args, **kwargs)
