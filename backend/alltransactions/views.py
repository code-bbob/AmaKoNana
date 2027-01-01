from django.shortcuts import render
from datetime import timedelta
from rest_framework.response import Response
import random
from decimal import Decimal
from .serializers import PurchaseTransactionSerializer,PurchaseReturnSerializer,SalesTransactionSerializer,SalesReturnSerializer,VendorSerializer,VendorTransactionSerializer,EmployeeTransactionSerializer, ExpensesSerializer, WithdrawalSerializer, ClosingCashSerializer, CustomerSerializer
from enterprise.models import Branch
from enterprise.permissions import IsAdminRole
from rest_framework.views import APIView
from rest_framework import status
from .models import PurchaseTransaction,SalesTransaction,Vendor,VendorTransactions,SalesReturn,Purchase,Sales,PurchaseReturn,EmployeeTransactions, Expenses
from rest_framework.permissions import IsAuthenticated
from allinventory.models import Product,Brand
from django.utils.dateparse import parse_date
from django.utils import timezone
from datetime import date, datetime,time
from django.utils.dateparse import parse_date
from rest_framework.pagination import PageNumberPagination
from django.utils.timezone import make_aware,localtime
from django.db.models import Max, Q, Sum
from .models import Customer
from django.db import transaction
from .models import Debtor, DebtorTransaction
from .serializers import DebtorSerializer, DebtorTransactionSerializer
import json
from alltransactions.models import EmployeeTransactionDetail,Withdrawal, ClosingCash
from order.models import Order
from .models import NCM, NCMTransaction
from .serializers import NCMSerializer, NCMTransactionSerializer
from enterprise.models import Employee
from enterprise.serializers import EmployeeSerializer


# Create your views here.

class PurchaseTransactionView(APIView):
    
    def post(self, request, format=None):
        user = request.user
        enterprise = user.employee.enterprise.id
        request.data['enterprise'] = enterprise
        request.data['employee'] = user.employee
        serializer = PurchaseTransactionSerializer(data=request.data)
        if serializer.is_valid():
            serializer.save()
            return Response(serializer.data, status=status.HTTP_201_CREATED)
        return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)
    
    def get(self, request,pk=None,branch=None, format=None):
        print("HERE")
        user = request.user
        enterprise = user.employee.enterprise
        search = request.GET.get('search')
        start_date = request.GET.get('start_date')
        end_date = request.GET.get('end_date')
        transactions = PurchaseTransaction.objects.filter(enterprise=enterprise)

        if pk:
            purchase_transaction = PurchaseTransaction.objects.get(id=pk)
            serializer = PurchaseTransactionSerializer(purchase_transaction)
            return Response(serializer.data)
        
        if branch:
            transactions = PurchaseTransaction.objects.filter(enterprise=enterprise,branch=branch)
        
        if search:
            phone_transactions = transactions.filter(purchase__product__name__startswith = search)
            vendor_trasactions = transactions.filter(vendor__name__icontains = search)
            bill_transactions = transactions.filter(bill_no__iexact = search)
            transactions = phone_transactions.union(vendor_trasactions,bill_transactions)
        
        if start_date and end_date:
            start_date = parse_date(start_date)
            end_date = parse_date(end_date)

        if start_date and end_date:
            transactions = PurchaseTransaction.objects.filter(
                date__range=(start_date, end_date)
            )

        transactions = transactions.order_by('-date','-id')


        paginator = PageNumberPagination()
        paginator.page_size = 5  # Set the page size here
        paginated_transactions = paginator.paginate_queryset(transactions, request)

        serializer = PurchaseTransactionSerializer(paginated_transactions, many=True)
        return paginator.get_paginated_response(serializer.data)
    
    def patch(self,request,pk,format=None):
        data = request.data
        data['enterprise'] = request.user.employee.enterprise.id
        role = request.user.employee.role
        if role != "Admin":
            return Response("Unauthorized")
        try:
            purchase_transaction = PurchaseTransaction.objects.get(id=pk)
        except PurchaseTransaction.DoesNotExist:
            return Response(status=status.HTTP_404_NOT_FOUND)

        serializer = PurchaseTransactionSerializer(purchase_transaction,data=data,partial=True)
        #print("asdmnb",serializer)
        if serializer.is_valid():
            serializer.save()
            return Response(serializer.data)
        return Response(serializer.errors)
    
    def delete(self, request, pk, format=None):
        with transaction.atomic():
            role = request.user.employee.role
            if role != "Admin":
                return Response("Unauthorized")

            purchase_transaction = PurchaseTransaction.objects.get(id=pk)
            purchases = purchase_transaction.purchase.all()
            returned_amount = 0

            # In‐memory caches
            products_cache = {}
            brands_cache = {}

            for purchase in purchases:
                if not purchase.returned:
                    # Cache and update product
                    pid = purchase.product.id
                    if pid not in products_cache:
                        products_cache[pid] = purchase.product
                    product = products_cache[pid]
                    product.count -= purchase.quantity
                    product.stock -= purchase.quantity * product.selling_price

                    # Cache and update brand
                    bid = product.brand.id
                    if bid not in brands_cache:
                        brands_cache[bid] = product.brand
                    brand = brands_cache[bid]
                    brand.count -= purchase.quantity
                    brand.stock -= purchase.quantity * product.selling_price
                else:
                    returned_amount += purchase.total_price

            # Save each unique product and brand once
            for product in products_cache.values():
                product.save()
            for brand in brands_cache.values():
                brand.save()
            
            # Remove any related vendor transactions
            vts = VendorTransactions.objects.filter(purchase_transaction=purchase_transaction)
            for vt in vts:
                vt.delete()

            purchase_transaction.delete()
            return Response("Deleted")


class SalesTransactionView(APIView):
        
    def post(self, request, format=None):
        user = request.user
        enterprise = user.employee.enterprise
        data = request.data.copy()

        use_loyalty_points = str(data.pop('use_loyalty_points', 'false')).lower() in ['true', '1', 'yes', 'on']
        loyalty_points_used = float(data.pop('loyalty_points_used', 0) or 0)

        data['enterprise'] = enterprise.id
        data['employee'] = user.employee.id

        customer_for_loyalty = None
        sale_customer = None
        total_amount = float(data.get('total_amount', 0) or 0)
        phone_number = data.get('phone_number')

        if phone_number:
            sale_customer = Customer.objects.filter(
                enterprise=enterprise,
                phone_number=phone_number,
            ).first()

        if use_loyalty_points:
            if not phone_number:
                return Response({'error': 'Customer phone number is required when using loyalty points.'}, status=status.HTTP_400_BAD_REQUEST)

            customer_for_loyalty = sale_customer

            if not customer_for_loyalty:
                return Response({'error': 'Customer not found for loyalty points usage.'}, status=status.HTTP_400_BAD_REQUEST)

            points_required = loyalty_points_used if loyalty_points_used > 0 else total_amount
            if points_required <= 0:
                return Response({'error': 'Invalid sale amount for loyalty points usage.'}, status=status.HTTP_400_BAD_REQUEST)

            # Allow fractional totals; compare as Decimals and deduct precisely.
            current_points = Decimal(str(customer_for_loyalty.loyalty_points or '0'))
            req_points = Decimal(str(points_required))
            if req_points > current_points:
                return Response({'error': 'Insufficient loyalty points for this sale.'}, status=status.HTTP_400_BAD_REQUEST)

            data['amount_paid'] = 0
            data['cash_amount'] = 0
            data['card_amount'] = 0
            data['online_amount'] = 0
            data['fonepay_amount'] = 0
            data['credited_amount'] = 0

        serializer = SalesTransactionSerializer(data=data)
        if serializer.is_valid():
            with transaction.atomic():
                sale = serializer.save()
                if use_loyalty_points and customer_for_loyalty:
                    points_required = loyalty_points_used if loyalty_points_used > 0 else total_amount
                    deduction = Decimal(str(points_required))
                    current_points = Decimal(str(customer_for_loyalty.loyalty_points or '0'))
                    new_points = current_points - deduction
                    if new_points < Decimal('0'):
                        new_points = Decimal('0')
                    # Store with two decimal places
                    customer_for_loyalty.loyalty_points = new_points.quantize(Decimal('0.01'))
                    customer_for_loyalty.save(update_fields=['loyalty_points'])

                if sale_customer and not use_loyalty_points:
                    earned_points = (Decimal(str(sale.amount_paid)) * Decimal('1')).quantize(Decimal('0.01'))
                    if earned_points > Decimal('0'):
                        current_points = Decimal(str(sale_customer.loyalty_points or '0'))
                        sale_customer.loyalty_points = (current_points + earned_points).quantize(Decimal('0.01'))
                        sale_customer.save(update_fields=['loyalty_points'])
            return Response(SalesTransactionSerializer(sale).data, status=status.HTTP_201_CREATED)
        return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)
        
    def get(self, request,pk=None,branch=None, format=None):
        user = request.user
        enterprise = user.employee.enterprise
        search = request.GET.get('search')
        start_date = request.GET.get('start_date')
        end_date = request.GET.get('end_date')
        is_return = False
        import re
        if search:
            pattern = r'\breturn(ed)?\b'

            is_return = bool(re.search(pattern, search, re.IGNORECASE))
            search = re.sub(pattern, '', search, flags=re.IGNORECASE).strip()
        
        transactions = SalesTransaction.objects.filter(enterprise=enterprise, hidden=False)

        if pk:
            sales_transaction = SalesTransaction.objects.get(id=pk)
            serializer = SalesTransactionSerializer(sales_transaction)
            return Response(serializer.data)
        
        if branch and not is_return:
            transactions = SalesTransaction.objects.filter(enterprise=enterprise,branch=branch, hidden=False)
        elif branch and is_return:
            transactions = SalesTransaction.objects.filter(enterprise=enterprise,branch=branch)
            print("Return")

        
        if search:
            product_transactions = transactions.filter(sales__product__name__istartswith = search)
            customer_transactions = transactions.filter(name__icontains = search)
            phone_transactions = transactions.filter(phone_number__icontains = search)
            print(phone_transactions)
            bill_transactions = transactions.filter(bill_no__iexact = search)
            transactions = product_transactions.union(customer_transactions,phone_transactions,bill_transactions)
        
        if start_date and end_date:
            start_date = parse_date(start_date)
            end_date = parse_date(end_date)

        if start_date and end_date:
            
            transactions = SalesTransaction.objects.filter(
                date__range=(start_date, end_date),
                hidden=False
            )

        transactions = transactions.order_by('-date','-id')


        paginator = PageNumberPagination()
        paginator.page_size = 5  # Set the page size here
        paginated_transactions = paginator.paginate_queryset(transactions, request)

        serializer = SalesTransactionSerializer(paginated_transactions, many=True)
        return paginator.get_paginated_response(serializer.data)
    
    def patch(self,request,pk,format=None):
        data = request.data
        data['enterprise'] = request.user.employee.enterprise.id
        role = request.user.employee.role
        if role != "Admin":
            return Response("Unauthorized")

        try:
            sales_transaction = SalesTransaction.objects.get(id=pk)
        except SalesTransaction.DoesNotExist:
            return Response(status=status.HTTP_404_NOT_FOUND)

        # Keep original values to adjust loyalty points correctly
        orig_method = sales_transaction.method
        orig_amount_paid = sales_transaction.amount_paid if sales_transaction.amount_paid else 0
        orig_phone = sales_transaction.phone_number

        # Prepare and validate loyalty usage before saving
        new_data = data.copy()
        use_loyalty_points = str(new_data.pop('use_loyalty_points', 'false')).lower() in ['true', '1', 'yes', 'on']
        loyalty_points_used = float(new_data.pop('loyalty_points_used', 0) or 0)

        phone_number = new_data.get('phone_number') or orig_phone
        enterprise = request.user.employee.enterprise
        customer_for_loyalty = None
        if phone_number:
            customer_for_loyalty = Customer.objects.filter(
                enterprise=enterprise,
                phone_number=phone_number,
            ).first()

        if use_loyalty_points:
            if not phone_number:
                return Response({'error': 'Customer phone number is required when using loyalty points.'}, status=status.HTTP_400_BAD_REQUEST)

            if not customer_for_loyalty:
                return Response({'error': 'Customer not found for loyalty points usage.'}, status=status.HTTP_400_BAD_REQUEST)

            points_required = loyalty_points_used if loyalty_points_used > 0 else float(new_data.get('total_amount') or sales_transaction.total_amount or 0)
            if points_required <= 0:
                return Response({'error': 'Invalid sale amount for loyalty points usage.'}, status=status.HTTP_400_BAD_REQUEST)

            current_points = Decimal(str(customer_for_loyalty.loyalty_points or '0'))
            req_points = Decimal(str(points_required))
            if req_points > current_points:
                return Response({'error': 'Insufficient loyalty points for this sale.'}, status=status.HTTP_400_BAD_REQUEST)

            # Force amounts to zero when using loyalty points
            new_data['amount_paid'] = 0
            new_data['cash_amount'] = 0
            new_data['card_amount'] = 0
            new_data['online_amount'] = 0
            new_data['fonepay_amount'] = 0
            new_data['credited_amount'] = 0
            new_data['method'] = 'loyalty'

        serializer = SalesTransactionSerializer(sales_transaction, data=new_data, partial=True)
        if serializer.is_valid():
            with transaction.atomic():
                sale = serializer.save()

                # Determine customers before/after update
                orig_customer = Customer.objects.filter(phone_number=orig_phone, enterprise=enterprise).first() if orig_phone else None
                new_customer = Customer.objects.filter(phone_number=sale.phone_number, enterprise=enterprise).first() if sale.phone_number else None

                # Reverse effects of original transaction on orig_customer
                if orig_customer:
                    if orig_method == 'loyalty':
                        points_to_restore = Decimal(str(orig_amount_paid)) if orig_amount_paid > 0 else Decimal('0')
                        current_points = Decimal(str(orig_customer.loyalty_points or '0'))
                        orig_customer.loyalty_points = (current_points + points_to_restore).quantize(Decimal('0.01'))
                        orig_customer.save(update_fields=['loyalty_points'])
                    else:
                        earned_points = (Decimal(str(orig_amount_paid)) * Decimal('1')).quantize(Decimal('0.01'))
                        if earned_points > Decimal('0'):
                            current_points = Decimal(str(orig_customer.loyalty_points or '0'))
                            orig_customer.loyalty_points = (current_points - earned_points).quantize(Decimal('0.01'))
                            orig_customer.save(update_fields=['loyalty_points'])

                # Apply effects of the updated transaction to the (new) customer
                # If loyalty was used in this update, deduct points
                if (sale.method == 'loyalty') and customer_for_loyalty:
                    points_required = Decimal(str(loyalty_points_used)) if loyalty_points_used > 0 else Decimal(str(sale.total_amount or 0))
                    deduction = points_required
                    current_points = Decimal(str(customer_for_loyalty.loyalty_points or '0'))
                    new_points = current_points - deduction
                    if new_points < Decimal('0'):
                        new_points = Decimal('0')
                    customer_for_loyalty.loyalty_points = new_points.quantize(Decimal('0.01'))
                    customer_for_loyalty.save(update_fields=['loyalty_points'])
                else:
                    # Award points for paid amount on non-loyalty transactions
                    if new_customer and sale.method != 'loyalty':
                        earned_points = (Decimal(str(sale.amount_paid or 0)) * Decimal('1')).quantize(Decimal('0.01'))
                        if earned_points > Decimal('0'):
                            current_points = Decimal(str(new_customer.loyalty_points or '0'))
                            new_customer.loyalty_points = (current_points + earned_points).quantize(Decimal('0.01'))
                            new_customer.save(update_fields=['loyalty_points'])

            return Response(SalesTransactionSerializer(sale).data)
        return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)
        
    @transaction.atomic
    def delete(self, request, pk, format=None):
        sales_transaction = SalesTransaction.objects.get(id=pk)
        role = request.user.employee.role
        modify_stock = request.GET.get('flag')
        amt_paid = sales_transaction.amount_paid if sales_transaction.amount_paid else 0
        customer = Customer.objects.filter(phone_number=sales_transaction.phone_number, enterprise=sales_transaction.enterprise).first()
        #if it was a loyalty points transaction, we need to restore the points to the customer
        use_loyalty_points = sales_transaction.method == "loyalty"
        for sale in sales_transaction.sales.all():
            if sale.returned:
                # Handle returned sales
                return Response("Cannot delete transaction with returned sales")
        if role != "Admin":
            return Response("Unauthorized")
        if modify_stock == 'false':
            sales_transaction.delete()
            return Response("Deleted")

        sales = sales_transaction.sales.all()

        # Memory caches for products and brands
        products_cache = {}
        brands_cache = {}

        for sale in sales:
            # preserve your original check
            if not sale.returned:
                # cache and update product
                pid = sale.product.id
                if pid not in products_cache:
                    products_cache[pid] = sale.product
                product = products_cache[pid]
                product.count += sale.quantity
                product.stock += sale.product.selling_price * sale.quantity

                # cache and update brand
                bid = product.brand.id
                if bid not in brands_cache:
                    brands_cache[bid] = product.brand
                brand = brands_cache[bid]
                brand.count += sale.quantity
                brand.stock += sale.product.selling_price * sale.quantity

        # save each unique product and brand once
        print(products_cache)
        for product in products_cache.values():
            product.save()
        for brand in brands_cache.values():
            brand.save()

        dt = DebtorTransaction.objects.filter(all_sales_transaction=sales_transaction).first()
        if dt:
            dt.delete()
        
        nts = NCMTransaction.objects.filter(all_sales_transaction=sales_transaction)
        for nt in nts:
            nt.delete()
        
        ncmts = NCMTransaction.objects.filter(all_sales_transaction=sales_transaction)
        for ncmt in ncmts:
            ncmt.delete()

        sales_transaction.delete()

        if customer:
            if not use_loyalty_points:
                earned_points = (Decimal(str(amt_paid)) * Decimal('0.025')).quantize(Decimal('0.01'))
                current_points = Decimal(str(customer.loyalty_points or '0'))
                customer.loyalty_points = (current_points - earned_points).quantize(Decimal('0.01'))
                customer.save(update_fields=['loyalty_points'])
            else:
                # If it was a loyalty points transaction, restore the points
                points_to_restore = Decimal(str(amt_paid)) if amt_paid > 0 else Decimal('0')
                current_points = Decimal(str(customer.loyalty_points or '0'))
                customer.loyalty_points = (current_points + points_to_restore).quantize(Decimal('0.01'))
                customer.save(update_fields=['loyalty_points'])

        return Response("Deleted")

        
class VendorView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request, branch=None, pk=None, *args, **kwargs):
        id = request.GET.get("id")
        role = request.user.employee.role
        enterprise = request.user.employee.enterprise
        
        # If pk is provided in URL, get specific vendor
        if pk:
            try:
                vendor = Vendor.objects.get(id=pk, enterprise=enterprise)
                if branch and vendor.branch != branch:
                    return Response({"error": "Vendor not found in specified branch"}, 
                                  status=status.HTTP_404_NOT_FOUND)
                serializer = VendorSerializer(vendor)
                return Response(serializer.data)
            except Vendor.DoesNotExist:
                return Response({"error": "Vendor not found"}, 
                              status=status.HTTP_404_NOT_FOUND)
        
        # If id is provided in query params, get specific vendor
        if id:
            try:
                vendor = Vendor.objects.get(id=id, enterprise=enterprise)
                if branch and vendor.branch != branch:
                    return Response({"error": "Vendor not found in specified branch"}, 
                                  status=status.HTTP_404_NOT_FOUND)
                serializer = VendorSerializer(vendor)
                return Response(serializer.data)
            except Vendor.DoesNotExist:
                return Response({"error": "Vendor not found"}, 
                              status=status.HTTP_404_NOT_FOUND)
        
        # Get all vendors for the enterprise
        vendors = Vendor.objects.filter(enterprise=enterprise)
        
        # Filter by branch if provided
        if branch:
            vendors = vendors.filter(branch=branch)
            
        serializer = VendorSerializer(vendors, many=True)
        return Response(serializer.data)
    
    def post(self, request, *args, **kwargs):
        data = request.data
        data["enterprise"] = request.user.employee.enterprise.id
        serializer = VendorSerializer(data=data)
        if serializer.is_valid(raise_exception=True):
            serializer.save()
            return Response(serializer.data, status=status.HTTP_201_CREATED)
        return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)
    
    def delete(self, request, pk=None, branch=None, *args, **kwargs):
        role = request.user.employee.role
        if role != "Admin":
            return Response({"error": "Unauthorized"}, status=status.HTTP_403_FORBIDDEN)
        
        enterprise = request.user.employee.enterprise
        
        if not pk:
            return Response({"error": "Vendor ID is required"}, 
                          status=status.HTTP_400_BAD_REQUEST)
        
        try:
            vendor = Vendor.objects.get(id=pk, enterprise=enterprise)
            
            # If branch is specified, verify vendor belongs to that branch
            if branch and vendor.branch != branch:
                return Response({"error": "Vendor not found in specified branch"}, 
                              status=status.HTTP_404_NOT_FOUND)
            
            vendor.delete()
            return Response({"message": "Vendor deleted successfully"}, 
                          status=status.HTTP_200_OK)
            
        except Vendor.DoesNotExist:
            return Response({"error": "Vendor not found"}, 
                          status=status.HTTP_404_NOT_FOUND)
    
class VendorTransactionView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self,request,branch=None,pk=None):
        role = request.user.employee.role
        if role != "Admin":
            return Response("Unauthorized")
        if pk:
            vendor_transactions = VendorTransactions.objects.get(id=pk)
            serializer = VendorTransactionSerializer(vendor_transactions)
            return Response(serializer.data)
        query = request.GET.get('search')
        start_date = request.GET.get('start_date')
        end_date = request.GET.get('end_date')
        vendor_transactions = VendorTransactions.objects.filter(enterprise = request.user.employee.enterprise)
        if branch:
            vendor_transactions = vendor_transactions.filter(branch = branch)
        if query:
            vendor_transactions_name = vendor_transactions.filter(vendor__name__icontains=query,enterprise = request.user.employee.enterprise)
            vendor_transactions_brand = vendor_transactions.filter(vendor__brand__name__icontains=query,enterprise = request.user.employee.enterprise)
            vendor_transactions = vendor_transactions_name.union(vendor_transactions_brand)

        if start_date and end_date:
            start_date = parse_date(start_date)
            end_date = parse_date(end_date)

        if start_date and end_date:
            
            vendor_transactions = vendor_transactions.filter(
                date__range=(start_date, end_date)
            )

        vendor_transactions = vendor_transactions.order_by('-date','-id')

        paginator = PageNumberPagination()
        paginator.page_size = 5  # Set the page size here
        paginated_transactions = paginator.paginate_queryset(vendor_transactions, request)

        serializer = VendorTransactionSerializer(paginated_transactions, many=True)
        return paginator.get_paginated_response(serializer.data)
    
    def post(self,request,*args, **kwargs):
        role = request.user.employee.role
        if role != "Admin":
            return Response("Unauthorized")
        data = request.data
        data["enterprise"] = request.user.employee.enterprise.id
        serializer = VendorTransactionSerializer(data=data)
        if serializer.is_valid(raise_exception=True):
            serializer.save()
            return Response(serializer.data, status=status.HTTP_201_CREATED)
        return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)
    
    def patch(self,request,pk):
        role = request.user.employee.role
        if role != "Admin":
            return Response("Unauthorized")
        data = request.data
        data["enterprise"] = request.user.employee.enterprise.id
        role = request.user.employee.role
        if role != "Admin":
            return Response("Unauthorized")
        vendor_transaction = VendorTransactions.objects.get(id=pk)
        serializer = VendorTransactionSerializer(vendor_transaction,data=data,partial=True)
        if serializer.is_valid():
            serializer.save()
            return Response(serializer.data)
        return Response(serializer.errors)
    
    def delete(self,request,pk):
        role = request.user.employee.role
        if role != "Admin":
            return Response("Unauthorized")
        vendor_transaction = VendorTransactions.objects.get(id=pk)
        vendor_transaction.delete()
        return Response("Deleted")
    
class StatsView(APIView):
    # permission_classes = [IsAuthenticated]

    def get(self,request, branch=None):
        
        print("HERE")

        start_date = request.GET.get('start_date')
        end_date = request.GET.get('end_date')

        if not start_date or not end_date:
            today = timezone.localdate()
            start_date = today.replace(day=1)  # First day of the current month
            end_date = today
        
        start_date = parse_date(start_date) if isinstance(start_date, str) else start_date
        end_date = parse_date(end_date) if isinstance(end_date, str) else end_date


        enterprise = request.user.employee.enterprise
    
        allstock = Product.objects.filter(enterprise = enterprise, branch=branch).count()
        allbrands = Brand.objects.filter(enterprise = enterprise, branch=branch).count()

        monthlypurchases = Purchase.objects.filter(purchase_transaction__enterprise = enterprise,purchase_transaction__branch=branch,purchase_transaction__date__range=(start_date, end_date))
        monthlysales = Sales.objects.filter(sales_transaction__enterprise = enterprise,sales_transaction__branch=branch,sales_transaction__date__range=(start_date, end_date))

        dailypurchases = Purchase.objects.filter(purchase_transaction__enterprise = enterprise,purchase_transaction__branch=branch,purchase_transaction__date = today)
        dailysales = Sales.objects.filter(sales_transaction__enterprise = enterprise,sales_transaction__branch=branch,sales_transaction__date = today)




        ptamt = 0
        dailyptamt = 0
        daily_profit = 0
        monthly_profit = 0

        for p in monthlypurchases:
            ptamt += p.total_price if p.total_price else 0

        for p in dailypurchases:
            dailyptamt += p.total_price if p.total_price else 0

        stamt = 0
        dailystamt = 0
        for sale in monthlysales:
           stamt += sale.total_price if sale.total_price else 0
           product = sale.product
           monthly_profit += sale.total_price - product.cost_price * sale.quantity

        for sale in dailysales:
            dailystamt += sale.total_price if sale.total_price else 0
            product = sale.product
            daily_profit += sale.total_price - product.cost_price * sale.quantity


        stat = { 
            "enterprise" : enterprise.name,
            "daily":{
                "purchases" : dailypurchases.count(),
                "dailyptamt":dailyptamt,
                "sales": dailysales.count(),
                "dailystamt":dailystamt,
                "profit": round(daily_profit,2)
            },
            "monthly":{
                "purchases" : monthlypurchases.count(),
                "ptamt":ptamt,
                "stamt":stamt,
                "sales": monthlysales.count(),
                "profit": round(monthly_profit,2)
            },
            "stock": allstock,
            "brands" : allbrands
        }
        return Response(stat)
    

class PurchaseReturnView(APIView):

    permission_classes = [IsAuthenticated]


    def get(self, request,branch=None):
        enterprise = request.user.employee.enterprise
        search = request.GET.get('search')
        start_date = request.GET.get('start_date')
        end_date = request.GET.get('end_date')

        # Base QuerySet
        purchase_returns = PurchaseReturn.objects.filter(enterprise=enterprise)

        if branch:
            purchase_returns = purchase_returns.filter(branch=branch)

        # -----------------
        # 1) Search Filter
        # -----------------
        if search:
            name_filter = purchase_returns.filter(purchase_transaction__vendor__name__icontains=search)
            # amount_filter = purchase_returns.filter(amount__icontains=search)
            product_name = purchase_returns.filter(purchases__product__name__icontains=search)
            
            # union() will merge the two QuerySets without duplicates.
            purchase_returns = name_filter.union(product_name)
            if search.isdigit():
                id = purchase_returns.filter(id__icontains=search)
                purchase_returns = purchase_returns.union(id)

        # ---------------------
        # 2) Date Range Filter
        # ---------------------
        # Only attempt date range filter if both start and end date are provided
        if start_date and end_date:
            start_datetime = parse_date(start_date)
            end_datetime = parse_date(end_date)
            if start_datetime and end_datetime:
                # Combine with min and max time to capture full day range

                purchase_returns = purchase_returns.filter(
                    date__range=(start_datetime, end_datetime)
                )

        # ---------------------------------
        # 3) Sort and Paginate the Results
        # ---------------------------------
        purchase_returns = purchase_returns.order_by('-id')  # Sorting

        paginator = PageNumberPagination()
        paginator.page_size = 5  # Set your desired page size
        paginated_data = paginator.paginate_queryset(purchase_returns, request)

        serializer = PurchaseReturnSerializer(paginated_data, many=True)
        return paginator.get_paginated_response(serializer.data)
    
    def post(self,request):
        data = request.data 
        user = request.user
        enterprise = user.employee.enterprise
        data['enterprise'] = enterprise.id 
        if "date" in data:
            date_str = data["date"]
            # Assuming the format is 'YYYY-MM-DD'
            date_object = datetime.strptime(date_str, '%Y-%m-%d').date()
            data["date"] = date_object
        serializer = PurchaseReturnSerializer(data=data)
        if serializer.is_valid(raise_exception=True):
            serializer.save()
            return Response(serializer.data)
        return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)
    
    def delete(self,request,pk):
        role = request.user.employee.role
        if role != "Admin":
            return Response("Unauthorized")
        purchase_return = PurchaseReturn.objects.filter(id=pk).first()
        purchase = purchase_return.purchases.first()
        purchase.returned = False
        serializer = PurchaseReturnSerializer()
        serializer.delete(purchase_return)
        return Response(status=status.HTTP_204_NO_CONTENT)
    
class SalesReportView(APIView):

    permission_classes = [IsAuthenticated]

    def get(self,request,branch=None):
        
        search = request.GET.get('search')
        start_date = request.GET.get('start_date')
        end_date = request.GET.get('end_date')
        product = request.GET.get('product')

        sales = Sales.objects.filter(sales_transaction__enterprise = request.user.employee.enterprise, returned = False, sales_transaction__hidden = False)
        if branch:
            sales = sales.filter(sales_transaction__branch = branch)
        if search:
            first_date_of_month = timezone.localdate().replace(day=1)
            today = timezone.localdate()
            sales = sales.filter(product__brand__name__icontains = search)
            sales = sales.filter(sales_transaction__date__range=(first_date_of_month,today))
        
        if product:
            sales = sales.filter(product__name__startswith = product)


        if start_date and end_date:
            start_date = parse_date(start_date)
            end_date = parse_date(end_date)
            sales = sales.filter(sales_transaction__date__range=(start_date, end_date))
        elif start_date and not end_date:
            start_date = parse_date(start_date)
            sales = sales.filter(sales_transaction__date__gte=start_date)
        elif end_date and not start_date:
            end_date = parse_date(end_date)
            sales = sales.filter(sales_transaction__date__lte=end_date)
        
        sales = sales.order_by('sales_transaction__date','sales_transaction__method','id') 
        if not search and not start_date and not end_date:
            sales = sales.filter(sales_transaction__date = timezone.localdate())

        count = sales.count()

        subtotal_sales = 0  # sum before discount
        total_discount = 0  # sum of per-line discount amounts
        cash_sales = 0
        card_sales = 0
        online_sales = 0
        fonepay_sales = 0
        st = []
        write_off = 0
        rows = []
        for sale in sales:
            if sale.sales_transaction.id not in st:
                if sale.sales_transaction.is_ncm == False and sale.sales_transaction.method != "loyalty":
                    write_off += sale.sales_transaction.total_amount - sale.sales_transaction.amount_paid
                st.append(sale.sales_transaction.id)
                cash_sales += sale.sales_transaction.cash_amount or 0
                card_sales += sale.sales_transaction.card_amount or 0
                online_sales += sale.sales_transaction.online_amount or 0
                fonepay_sales += sale.sales_transaction.fonepay_amount or 0
            line_subtotal = (sale.unit_price or 0) * (sale.quantity or 0)
            line_discount = sale.discount or 0
            line_net = line_subtotal - line_discount
            subtotal_sales += line_subtotal
            total_discount += line_discount
            rows.append({
                "id": sale.id,
                "bill_no": sale.sales_transaction.bill_no,
                "date": sale.sales_transaction.date,
                "brand": sale.product.brand.name,
                "quantity": sale.quantity,
                "product": sale.product.name,
                "unit_price": sale.unit_price,
                "line_subtotal": line_subtotal,
                "discount": line_discount,
                "total_price": line_net,
                "method": sale.sales_transaction.method,
                "remark": sale.sales_transaction.remark,
                "transaction_id": sale.sales_transaction.id
            })
        net_sales = subtotal_sales - total_discount
        rows.append({
            "count": count,
            "subtotal_sales": subtotal_sales,
            "total_discount": total_discount,
            "total_sales": net_sales,
            "write_off": write_off,
            "net_sales": net_sales - write_off,
            "cash_sales": cash_sales,
            "card_sales": card_sales,
            "online_sales": online_sales,
            "fonepay_sales": fonepay_sales,
        })
        return Response(rows)

class PurchaseReportView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request, branch=None):
        search = request.GET.get('search')
        start_date = request.GET.get('start_date')
        end_date = request.GET.get('end_date')
        product = request.GET.get('product')

        purchases = Purchase.objects.filter(purchase_transaction__enterprise=request.user.employee.enterprise)
        if branch:
            purchases = purchases.filter(purchase_transaction__branch=branch)
        if search:
            first_date_of_month = timezone.localdate().replace(day=1)
            today = timezone.localdate()
            purchases = purchases.filter(product__brand__name__icontains=search)
            purchases = purchases.filter(purchase_transaction__date__range=(first_date_of_month, today))
        if product:
            purchases = purchases.filter(product__name__startswith=product)
        if start_date and end_date:
            start_date = parse_date(start_date)
            end_date = parse_date(end_date)
            purchases = purchases.filter(purchase_transaction__date__range=(start_date, end_date))
        if not search and not start_date and not end_date:
            purchases = purchases.filter(purchase_transaction__date=timezone.localdate())
        
        purchases = purchases.order_by('purchase_transaction__date', 'id')

        count = purchases.count()
        subtotal_purchases = 0
        rows = []
        cash_purchases = 0
        for purchase in purchases:
            line_subtotal = (purchase.unit_price or 0) * (purchase.quantity or 0)
            subtotal_purchases += line_subtotal
            rows.append({
                'date': purchase.purchase_transaction.date,
                'brand': purchase.product.brand.name,
                'quantity': purchase.quantity,
                'product': purchase.product.name,
                'unit_price': purchase.unit_price,
                'line_subtotal': line_subtotal,
                'total_price': line_subtotal,
                'method': purchase.purchase_transaction.method,
                'transaction_id': purchase.purchase_transaction.id
            })
            if purchase.purchase_transaction.method == 'cash':
                cash_purchases += line_subtotal
        rows.append({
            'count': count,
            'subtotal_purchases': subtotal_purchases,
            'total_purchases': subtotal_purchases,
            'cash_purchases': cash_purchases,
        })
        return Response(rows)
     
class NextBillNo(APIView):
    def get(self,request):
        max_bill_no = SalesTransaction.objects.filter(
            enterprise=request.user.employee.enterprise,
        ).aggregate(max_bill_no=Max('bill_no'))['max_bill_no']
        
        if max_bill_no is None:
            next_bill_no = 1
        else:
            next_bill_no = max_bill_no + 1
        
        return Response({'bill_no':next_bill_no})
    
class EmployeeTransactionView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self,request,pk=None,branch=None, employee_pk = None):
        if pk:
            employee_transactions = EmployeeTransactions.objects.get(id=pk)
            serializer = EmployeeTransactionSerializer(employee_transactions)
            return Response(serializer.data)

        query = request.GET.get('search')
        start_date = request.GET.get('start_date')
        end_date = request.GET.get('end_date')
        employee_transactions = EmployeeTransactions.objects.filter(enterprise = request.user.employee.enterprise)
        if branch:
            employee_transactions = employee_transactions.filter(branch = branch)

        if employee_pk:
            employee_transactions = employee_transactions.filter(employee = employee_pk)
        
        if query:
            employee_transactions = employee_transactions.filter(
                Q(employee__name__icontains=query) | Q(employee__branch__name__icontains=query)
            )

        if start_date and end_date:
            start_date = parse_date(start_date)
            end_date = parse_date(end_date)

        if start_date and end_date:
            
            employee_transactions = employee_transactions.filter(
                date__range=(start_date, end_date)
            )

        employee_transactions = employee_transactions.order_by('-id')

        paginator = PageNumberPagination()
        paginator.page_size = 5  # Set the page size here
        paginated_transactions = paginator.paginate_queryset(employee_transactions, request)

        serializer = EmployeeTransactionSerializer(paginated_transactions, many=True)
        return paginator.get_paginated_response(serializer.data)
    
    def post(self,request,*args, **kwargs):
        data = request.data
        data["enterprise"] = request.user.employee.enterprise.id
        role = request.user.employee.role
        if role == "Employee":
            return Response("Unauthorized")
        serializer = EmployeeTransactionSerializer(data=data)
        if serializer.is_valid(raise_exception=True):
            serializer.save()
            return Response(serializer.data, status=status.HTTP_201_CREATED)
        return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)
    
    def patch(self,request,pk):
        data = request.data
        data["enterprise"] = request.user.employee.enterprise.id
        role = request.user.employee.role
        if role != "Admin":
            return Response("Unauthorized")
        employee_transaction = EmployeeTransactions.objects.get(id=pk)
        serializer = EmployeeTransactionSerializer(employee_transaction,data=data,partial=True)
        if serializer.is_valid():
            serializer.save()
            return Response(serializer.data)
        return Response(serializer.errors)
    
    def delete(self,request,pk):
        role = request.user.employee.role
        if role != "Admin":
            return Response("Unauthorized")
        employee_transaction = EmployeeTransactions.objects.get(id=pk)
        employee_transaction.delete()
        return Response("Deleted")

class EmployeeSetBonusView(APIView):
    permission_classes = [IsAuthenticated]

    def _params(self, request):
        branch = request.query_params.get('branch') or request.data.get('branch')
        employee_pk = request.query_params.get('employee') or request.data.get('employee')
        bs_year = request.query_params.get('bs_year') or request.data.get('bs_year')
        return branch, employee_pk, bs_year

    def get(self, request):
        from .set_bonus import compute_set_summary
        branch, employee_pk, bs_year = self._params(request)
        try:
            summary = compute_set_summary(
                request.user.employee.enterprise,
                bs_year=bs_year,
                branch=branch,
                employee_pk=employee_pk,
            )
        except ValueError as exc:
            return Response({"detail": str(exc)}, status=status.HTTP_400_BAD_REQUEST)
        return Response(summary)

    def post(self, request):
        from .set_bonus import calculate_set_bonuses
        if request.user.employee.role == "Employee":
            return Response("Unauthorized")
        branch, employee_pk, bs_year = self._params(request)
        months = request.data.get('months')
        try:
            created = calculate_set_bonuses(
                request.user.employee.enterprise,
                bs_year=bs_year,
                branch=branch,
                employee_pk=employee_pk,
                months=months,
            )
        except ValueError as exc:
            return Response({"detail": str(exc)}, status=status.HTTP_400_BAD_REQUEST)
        return Response({
            "created_count": len(created),
            "created": [
                {
                    "id": tx.id,
                    "employee": tx.employee_id,
                    "employee_name": tx.employee.name,
                    "month": tx.set_bonus_bs_month,
                    "bs_year": tx.set_bonus_bs_year,
                    "amount": tx.amount,
                    "date": tx.date,
                    "desc": tx.desc,
                }
                for tx in created
            ],
        }, status=status.HTTP_201_CREATED)

class EmployeeView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self,request,branchId=None):
        employees = Employee.objects.filter(enterprise = request.user.employee.enterprise)
        if branchId:
            employees = employees.filter(branch = branchId)
        serializer = EmployeeSerializer(employees,many=True)
        return Response(serializer.data)
    
class CustomerView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self,request,pk):
        customer = Customer.objects.filter(phone_number=pk).first()
        if customer:
            sales = SalesTransaction.objects.filter(phone_number=customer.phone_number,enterprise=request.user.employee.enterprise)
            total_amount = 0
            for sale in sales:
                total_amount += sale.total_amount
            return Response({"name": customer.name, "phone_number": customer.phone_number, "total_spent": total_amount, "loyalty_points": customer.loyalty_points})
        else:
            return Response("Customer not found", status=status.HTTP_404_NOT_FOUND)

    def post(self,request):
        data = request.data
        enterprise = request.user.employee.enterprise
        customer_name = data.get("customer_name", "")
        phone_number = data["phone_number"]
        customer = Customer.objects.create(name=customer_name, phone_number=phone_number, enterprise=enterprise)
        if customer:
            total_spent = 0
            sales = SalesTransaction.objects.filter(phone_number=customer.phone_number, enterprise=enterprise)
            for sale in sales:
                total_spent += sale.total_amount
            return Response({"name": customer.name, "phone_number": customer.phone_number, "total_spent": total_spent})


class ListCustomerView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        """List enterprise customers using backend pagination (100/page)."""
        enterprise = request.user.employee.enterprise
        customers = Customer.objects.filter(enterprise=enterprise)

        search = (request.GET.get('search') or '').strip()
        if search:
            customers = customers.filter(
                Q(name__icontains=search) |
                Q(phone_number__icontains=search)
            )

        customers = customers.order_by('-loyalty_points', 'name')

        paginator = PageNumberPagination()
        paginator.page_size = 100
        paginator.page_size_query_param = None
        paginator.max_page_size = 100

        paginated_customers = paginator.paginate_queryset(customers, request)
        serializer = CustomerSerializer(paginated_customers, many=True)
        response = paginator.get_paginated_response(serializer.data)
        response.data['page'] = paginator.page.number
        response.data['page_size'] = paginator.page_size
        response.data['total_pages'] = paginator.page.paginator.num_pages
        return response


class CustomerLotteryView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request):
        """Draw X random winners from customers based on optional date range and loyalty weighting.
        
        Request body:
        {
            "num_winners": int,
            "use_loyalty_points": bool (default=True),
            "start_date": "YYYY-MM-DD" (optional),
            "end_date": "YYYY-MM-DD" (optional)
        }
        
        If date range provided: only customers with sales in that range are eligible.
        If use_loyalty_points=True: weighted by loyalty_points.
        If use_loyalty_points=False: all eligible customers have equal probability.
        """
        from datetime import datetime
        from alltransactions.models import SalesTransaction
        
        enterprise = request.user.employee.enterprise
        num_winners = int(request.data.get('num_winners', 1))
        use_loyalty_points = request.data.get('use_loyalty_points', True)
        start_date_str = request.data.get('start_date')
        end_date_str = request.data.get('end_date')
        
        if num_winners < 1:
            return Response(
                {'error': 'num_winners must be at least 1'},
                status=status.HTTP_400_BAD_REQUEST
            )
        
        # Determine eligible customers
        eligible_customers = set()
        
        if start_date_str and end_date_str:
            # Filter by sales within date range
            try:
                start_date = datetime.strptime(start_date_str, '%Y-%m-%d').date()
                end_date = datetime.strptime(end_date_str, '%Y-%m-%d').date()
            except ValueError:
                return Response(
                    {'error': 'Invalid date format. Use YYYY-MM-DD'},
                    status=status.HTTP_400_BAD_REQUEST
                )
            
            sales_in_range = SalesTransaction.objects.filter(
                enterprise=enterprise,
                date__gte=start_date,
                date__lte=end_date
            )
            
            for sale in sales_in_range:
                if sale.phone_number:
                    eligible_customers.add(sale.phone_number)
        else:
            # No date range: all customers are eligible
            all_customers = Customer.objects.filter(enterprise=enterprise)
            eligible_customers = {c.phone_number for c in all_customers}
        
        if not eligible_customers:
            return Response(
                {'error': 'No eligible customers found for the specified criteria'},
                status=status.HTTP_400_BAD_REQUEST
            )
        
        # Get customer objects for eligible customers
        customers = Customer.objects.filter(
            enterprise=enterprise,
            phone_number__in=eligible_customers
        )
        
        # Build lottery pool
        lottery_pool = []
        
        if use_loyalty_points:
            # Weighted by loyalty points
            for customer in customers:
                points = max(0, customer.loyalty_points or 0)
                entries = max(1, points)  # minimum 1 entry per customer
                lottery_pool.extend([customer] * entries)
        else:
            # Fair spin: each customer has exactly 1 entry
            lottery_pool = list(customers)
        
        if not lottery_pool:
            return Response(
                {'error': 'No customers available for lottery'},
                status=status.HTTP_400_BAD_REQUEST
            )
        
        # Draw winners (with replacement possible - same customer can win multiple times)
        available_winners = min(num_winners, len(lottery_pool))
        winners_list = random.sample(lottery_pool, available_winners)
        
        # Keep all winners including duplicates - each entry is a separate win
        serializer = CustomerSerializer(winners_list, many=True)
        return Response({
            'num_winners_requested': num_winners,
            'num_winners_drawn': len(winners_list),
            'use_loyalty_points': use_loyalty_points,
            'date_range': {
                'start_date': start_date_str,
                'end_date': end_date_str
            } if start_date_str and end_date_str else None,
            'eligible_customers_count': len(eligible_customers),
            'winners': serializer.data
        }, status=status.HTTP_200_OK)


class SalesReturnView(APIView):

    permission_classes = [IsAuthenticated]


    def get(self, request,branch=None):
        enterprise = request.user.employee.enterprise
        search = request.GET.get('search')
        start_date = request.GET.get('start_date')
        end_date = request.GET.get('end_date')

        # Base QuerySet
        sales_returns = SalesReturn.objects.filter(enterprise=enterprise)

        if branch:
            sales_returns = sales_returns.filter(branch=branch)

        # -----------------
        # 1) Search Filter
        # -----------------
        if search:
            name_filter = sales_returns.filter(sales_transaction__name=search)
            # amount_filter = purchase_returns.filter(amount__icontains=search)
            product_name = sales_returns.filter(sales__product__name__icontains=search)
            
            # union() will merge the two QuerySets without duplicates.
            sales_returns = name_filter.union(product_name)
            if search.isdigit():
                id = sales_returns.filter(id__icontains=search)
                sales_returns = sales_returns.union(id)

        # ---------------------
        # 2) Date Range Filter
        # ---------------------
        # Only attempt date range filter if both start and end date are provided
        if start_date and end_date:
            start_datetime = parse_date(start_date)
            end_datetime = parse_date(end_date)
            if start_datetime and end_datetime:
                # Combine with min and max time to capture full day range

                sales_returns = sales_returns.filter(
                    date__range=(start_datetime, end_datetime)
                )

        # ---------------------------------
        # 3) Sort and Paginate the Results
        # ---------------------------------
        sales_returns = sales_returns.order_by('-id')  # Sorting

        paginator = PageNumberPagination()
        paginator.page_size = 5  # Set your desired page size
        paginated_data = paginator.paginate_queryset(sales_returns, request)

        serializer = SalesReturnSerializer(paginated_data, many=True)
        return paginator.get_paginated_response(serializer.data)
    
    def post(self,request):
        data = request.data 
        user = request.user
        enterprise = user.employee.enterprise
        data['enterprise'] = enterprise.id 
        if "date" in data:
            date_str = data["date"]
            # Assuming the format is 'YYYY-MM-DD'
            date_object = datetime.strptime(date_str, '%Y-%m-%d').date()
            data["date"] = date_object
        serializer = SalesReturnSerializer(data=data)
        if serializer.is_valid(raise_exception=True):
            serializer.save()
            return Response(serializer.data)
        return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)
    
    def delete(self,request,pk):
        role = request.user.employee.role
        if role != "Admin":
            return Response("Unauthorized")
        purchase_return = SalesReturn.objects.filter(id=pk).first()
        serializer = SalesReturnSerializer()
        serializer.delete(purchase_return)
        return Response(status=status.HTTP_204_NO_CONTENT)
    

class DebtorsView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request, branchId=None):
        enterprise = request.user.employee.enterprise
        debtors = Debtor.objects.filter(enterprise=enterprise)
        
        if branchId:
            debtors = debtors.filter(branch=branchId)

        serializer = DebtorSerializer(debtors, many=True)
        return Response(serializer.data)
    
    def post(self, request):
        data = request.data
        data['enterprise'] = request.user.employee.enterprise.id
        serializer = DebtorSerializer(data=data)
        if serializer.is_valid(raise_exception=True):
            serializer.save()
            return Response(serializer.data, status=status.HTTP_201_CREATED)
        return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)

    def delete(self, request, pk):
        role = request.user.employee.role
        if role != "Admin":
            return Response("Unauthorized")
        debtor = Debtor.objects.filter(id=pk).first()
        if not debtor:
            return Response("Debtor not found", status=status.HTTP_404_NOT_FOUND)
        debtor.delete()
        return Response("Deleted", status=status.HTTP_204_NO_CONTENT)
    
class DebtorTransactionView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request, debtor_pk=None, pk=None, branch=None):
        enterprise = request.user.employee.enterprise
        debtor_transactions = DebtorTransaction.objects.filter(enterprise=enterprise)
        
        query = request.GET.get('search')
        start_date = request.GET.get('start_date')
        end_date = request.GET.get('end_date')
        if branch:
            debtor_transactions = debtor_transactions.filter(branch=branch)

        if pk:
            debtor_transactions = DebtorTransaction.objects.filter(id=pk, enterprise=enterprise).first()
            serializer = DebtorTransactionSerializer(debtor_transactions)
            return Response(serializer.data)
        
        if debtor_pk:
            debtor_transactions = debtor_transactions.filter(debtor=debtor_pk)

        if query:
            debtor_transactions = debtor_transactions.filter(
                Q(debtor__name__icontains=query) | Q(debtor__branch__name__icontains=query)
            )

        if start_date and end_date:
            start_date = parse_date(start_date)
            end_date = parse_date(end_date)

        if start_date and end_date:

            debtor_transactions = debtor_transactions.filter(
                date__range=(start_date, end_date)
            )

        debtor_transactions = debtor_transactions.order_by('-date','-id')


        paginator = PageNumberPagination()
        paginator.page_size = 5  # Set your desired page size
        paginated_data = paginator.paginate_queryset(debtor_transactions, request)

        serializer = DebtorTransactionSerializer(paginated_data, many=True)
        return paginator.get_paginated_response(serializer.data)
    
    def post(self, request):
        data = request.data
        data['enterprise'] = request.user.employee.enterprise.id
        serializer = DebtorTransactionSerializer(data=data)
        if serializer.is_valid(raise_exception=True):
            serializer.save()
            return Response(serializer.data, status=status.HTTP_201_CREATED)
        return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)
    
    def patch(self, request, pk):
        data = request.data
        data['enterprise'] = request.user.employee.enterprise.id
        role = request.user.employee.role
        if role != "Admin":
            return Response("Unauthorized")
        debtor_transaction = DebtorTransaction.objects.get(id=pk)
        serializer = DebtorTransactionSerializer(debtor_transaction, data=data, partial=True)
        if serializer.is_valid():
            serializer.save()
            return Response(serializer.data)
        return Response(serializer.errors)
    
    def delete(self, request, pk):
        role = request.user.employee.role
        if role != "Admin":
            return Response("Unauthorized")
        debtor_transaction = DebtorTransaction.objects.filter(id=pk).first()
        if not debtor_transaction:
            return Response("Debtor Transaction not found", status=status.HTTP_404_NOT_FOUND)
        debtor_transaction.delete()
        return Response("Deleted", status=status.HTTP_204_NO_CONTENT)


def filter_ncm_transactions(ncm_transactions, params):
    """Apply the search/date filters shared by the NCM list and bulk delete."""
    query = params.get('search')
    start_date = parse_date(params.get('start_date') or '')
    end_date = parse_date(params.get('end_date') or '')

    if query:
        # allow searching by description or branch name just like debtors
        ncm_transactions = ncm_transactions.filter(
            Q(desc__icontains=query) | Q(branch__name__icontains=query)
        )
    if start_date and end_date:
        ncm_transactions = ncm_transactions.filter(date__range=(start_date, end_date))
    return ncm_transactions


class NCMTransactionView(APIView):
    """CRUD API for NCMTransaction objects.

    Behaves almost identically to :class:`DebtorTransactionView` but does not
    require a related debtor; instead transactions are linked to the singleton
    *NCM* record for the enterprise.  The frontend will use this for the
    "NCM Transactions" submenu.
    """

    permission_classes = [IsAuthenticated]

    def get(self, request, ncm_pk=None, pk=None, branch=None):
        enterprise = request.user.employee.enterprise
        ncm_transactions = NCMTransaction.objects.filter(enterprise=enterprise, branch=branch)

        if pk:
            ncm_transactions = NCMTransaction.objects.filter(id=pk, enterprise=enterprise).first()
            serializer = NCMTransactionSerializer(ncm_transactions)
            return Response(serializer.data)

        # optionally restrict to specific ncm record (should be only one)
        if ncm_pk:
            ncm_transactions = ncm_transactions.filter(ncm=ncm_pk)

        ncm_transactions = filter_ncm_transactions(ncm_transactions, request.GET)
        ncm_transactions = ncm_transactions.order_by('-date','-id')

        paginator = PageNumberPagination()
        paginator.page_size = 5
        paginated_data = paginator.paginate_queryset(ncm_transactions, request)

        serializer = NCMTransactionSerializer(paginated_data, many=True)
        return paginator.get_paginated_response(serializer.data)

    def post(self, request):
        data = request.data
        enterprise = request.user.employee.enterprise
        data['enterprise'] = enterprise.id
        # Link to the same NCM account whose due the serializer updates
        ncm = NCM.objects.filter(enterprise=enterprise, branch=data.get('branch') or None).first()
        if not ncm:
            return Response({"detail": "This branch has no NCM account."}, status=status.HTTP_400_BAD_REQUEST)
        data['ncm'] = ncm.id
        serializer = NCMTransactionSerializer(data=data)
        if serializer.is_valid(raise_exception=True):
            serializer.save()
            return Response(serializer.data, status=status.HTTP_201_CREATED)
        return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)

    def patch(self, request, pk):
        data = request.data
        data['enterprise'] = request.user.employee.enterprise.id
        role = request.user.employee.role
        if role != "Admin":
            return Response("Unauthorized")
        ncm_transaction = NCMTransaction.objects.filter(id=pk, enterprise=request.user.employee.enterprise).first()
        if not ncm_transaction:
            return Response("NCM Transaction not found", status=status.HTTP_404_NOT_FOUND)
        if ncm_transaction.all_sales_transaction_id:
            return Response(
                {"detail": "NCM transactions linked to sales transactions cannot be edited."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        serializer = NCMTransactionSerializer(ncm_transaction, data=data, partial=True)
        if serializer.is_valid():
            serializer.save()
            return Response(serializer.data)
        return Response(serializer.errors)

    def delete(self, request, pk):
        role = request.user.employee.role
        if role != "Admin":
            return Response("Unauthorized")
        ncm_transaction = NCMTransaction.objects.filter(id=pk, enterprise=request.user.employee.enterprise).first()
        if not ncm_transaction:
            return Response("NCM Transaction not found", status=status.HTTP_404_NOT_FOUND)
        # NCMTransaction.delete() also takes the amount off the NCM due
        ncm_transaction.delete()
        return Response("Deleted", status=status.HTTP_204_NO_CONTENT)


class NCMTransactionBulkDeleteView(APIView):
    """Delete several NCM transactions of a branch at once.

    Body is either ``{"ids": [...]}`` or ``{"all": true}``. The latter deletes
    everything matching the same query params the list endpoint accepts.
    """

    permission_classes = [IsAuthenticated]

    @transaction.atomic
    def post(self, request, branch):
        employee = request.user.employee
        if employee.role != "Admin":
            return Response({"detail": "Only admins can delete NCM transactions."}, status=status.HTTP_403_FORBIDDEN)

        ncm_transactions = NCMTransaction.objects.filter(enterprise=employee.enterprise, branch=branch)
        if request.data.get('all') is True:
            ncm_transactions = filter_ncm_transactions(ncm_transactions, request.GET)
        else:
            ids = request.data.get('ids')
            if not isinstance(ids, list) or not ids or not all(type(i) is int for i in ids):
                return Response({"detail": "Select at least one transaction."}, status=status.HTTP_400_BAD_REQUEST)
            ncm_transactions = ncm_transactions.filter(id__in=ids)

        # Lock the rows so the amounts taken off the due match what is deleted
        rows = list(ncm_transactions.select_for_update(of=('self',)).values_list('id', 'ncm_id', 'amount'))
        amounts = {}
        for _, ncm_id, amount in rows:
            if ncm_id:
                amounts[ncm_id] = amounts.get(ncm_id, 0) + (amount or 0)
        for ncm in NCM.objects.select_for_update().filter(id__in=amounts):
            ncm.due = (ncm.due or 0) - amounts[ncm.id]
            ncm.save(update_fields=['due'])

        # Queryset delete skips NCMTransaction.delete(), so the due is only adjusted above
        NCMTransaction.objects.filter(id__in=[row[0] for row in rows]).delete()
        return Response({"deleted": len(rows)})
    

class VendorStatementView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request, vendorId=None, branch=None):
        print("HERE START")
        enterprise = request.user.employee.enterprise
        vendor = Vendor.objects.filter(id=vendorId, enterprise=enterprise).first()
        vendor_transactions = VendorTransactions.objects.filter(enterprise=enterprise,vendor=vendor)

        if not vendor:
            return Response("Vendor not found", status=status.HTTP_404_NOT_FOUND)

        start_date = request.GET.get('start_date')
        end_date = request.GET.get('end_date')

        if start_date:
            start_date = parse_date(start_date)
        
        if end_date:
            end_date = parse_date(end_date)

    
        if start_date and end_date:
            vendor_transactions = vendor_transactions.filter(
                date__range=(start_date, end_date)
            )
        elif start_date and not end_date:
            vendor_transactions = vendor_transactions.filter(
                date__gte=start_date
            )
        elif not start_date and end_date:
            vendor_transactions = vendor_transactions.filter(
                date__lte=end_date
            )

        vendor_transactions = vendor_transactions.order_by('date','id')
        vendor = VendorSerializer(vendor).data 
        # Calculate previous due when a start_date is provided
        previous_due = 0
        if start_date:
            print("HERE IN")
            prev_sum = VendorTransactions.objects.filter(
                enterprise=enterprise,
                vendor_id=vendorId,
                date__lt=start_date
            ).aggregate(total=Sum('amount'))['total'] or 0
            # Running formula is running -= amount, so opening due = -sum(amount before start)
            previous_due = -float(prev_sum)
            print("HERE", previous_due)
            vendor['previous_due'] = previous_due
            print("VENDOR", vendor)
        vts = VendorTransactionSerializer(vendor_transactions, many=True).data
        return Response({'vendor_data': vendor, 'vendor_transactions': vts})
    
class DebtorStatementView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request, debtorId=None, branch=None):
        enterprise = request.user.employee.enterprise
        debtor = Debtor.objects.filter(id=debtorId, enterprise=enterprise).first()
        debtor_transactions = DebtorTransaction.objects.filter(enterprise=enterprise, debtor=debtor)

        if not debtor:
            return Response("Debtor not found", status=status.HTTP_404_NOT_FOUND)

        start_date = request.GET.get('start_date')
        end_date = request.GET.get('end_date')

        if start_date and end_date:
            start_date = parse_date(start_date)
            end_date = parse_date(end_date)

    
        if start_date and end_date:
            debtor_transactions = debtor_transactions.filter(
                date__range=(start_date, end_date)
            )
        elif start_date and not end_date:
            debtor_transactions = debtor_transactions.filter(
                date__gte=start_date
            )
        elif not start_date and end_date:
            debtor_transactions = debtor_transactions.filter(
                date__lte=end_date
            )

        debtor_transactions = debtor_transactions.order_by('date','id')
        debtor = DebtorSerializer(debtor).data
        # Calculate previous due when a start_date is provided
        previous_due = 0
        if start_date:
            prev_sum = DebtorTransaction.objects.filter(
                enterprise=enterprise,
                debtor_id=debtorId,
                date__lt=start_date
            ).aggregate(total=Sum('amount'))['total'] or 0
            # Running formula is running -= amount, so opening due = -sum(amount before start)
            previous_due = -float(prev_sum)
            debtor['previous_due'] = previous_due
        dts = DebtorTransactionSerializer(debtor_transactions, many=True).data
        return Response({'debtor_data': debtor, 'debtor_transactions': dts})
    

class EmployeeStatementView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request, employeeId=None, branch=None):
        enterprise = request.user.employee.enterprise
        employee = Employee.objects.filter(id=employeeId, enterprise=enterprise).first()
        employee_transactions = EmployeeTransactions.objects.filter(enterprise=enterprise, employee=employee)
        due = 0
        if not employee:
            return Response("Employee not found", status=status.HTTP_404_NOT_FOUND)

        start_date = request.GET.get('start_date')
        end_date = request.GET.get('end_date')

        if start_date and end_date:
            start_date = parse_date(start_date)
            end_date = parse_date(end_date)

        if start_date and end_date:
            due = 0
            employee_transactions = employee_transactions.filter(
                date__range=(start_date, end_date)
            )
            for st in EmployeeTransactions.objects.filter(employee=employee, enterprise=enterprise, date__lt=start_date).order_by('date','id'):
                due += st.amount
        elif start_date and not end_date:
            employee_transactions = employee_transactions.filter(
                date__gte=start_date
            )
            due = 0
            for st in EmployeeTransactions.objects.filter(employee=employee, enterprise=enterprise, date__lt=start_date).order_by('date','id'):
                due += st.amount
        elif not start_date and end_date:
            employee_transactions = employee_transactions.filter(
                date__lte=end_date
            )

        employee_transactions = employee_transactions.order_by('date','id')
        employee_data = EmployeeSerializer(employee).data
        # previous_due for employee when start_date provided
        previous_due = 0
        if start_date:
            prev_sum = EmployeeTransactions.objects.filter(
                enterprise=enterprise,
                employee_id=employeeId,
                date__lt=start_date
            ).aggregate(total=Sum('amount'))['total'] or 0
            previous_due = float(prev_sum)
            employee_data['previous_due'] = previous_due
        sts = EmployeeTransactionSerializer(employee_transactions, many=True).data
        return Response({'employee_data': employee_data, 'employee_transactions': sts})


class ProductTransferView(APIView):

    permission_classes = [IsAuthenticated]

    @transaction.atomic
    def post(self, request):
        # Handle product transfer logic here
        from_branch = request.data.get('from_branch')
        to_branch = request.data.get('to_branch')
        # date = request.data.get('date')
        date = timezone.localdate()  # Use current date for transfer
        products = request.data.get('products')
        print("This is products: ", products)

        # branch = request.user.employee.branch
        # if branch != from_branch:
            # return Response("Unauthorized branch for transfer", status=status.HTTP_403_FORBIDDEN)
        enterprise = request.user.employee.enterprise.id

        sales = []
        purchase = []
        for product in products:
            product_barcode = product.get('product')
            if product_barcode:
                # Perform the transfer logic for each product
                sales.append({
                    'product': Product.objects.get(uid=product_barcode, branch=from_branch).id,
                    'quantity': product.get('quantity', 0),
                    'unit_price': product.get('unit_price', 0),
                })

                purchase.append({
                    'product': Product.objects.get(uid=product_barcode, branch=to_branch).id,
                    'quantity': product.get('quantity', 0),
                    'unit_price': product.get('unit_price', 0),
                })

        print("This is sales: ", sales)
        print("###########################\nThis is purchases: ", purchase)


        sales_data = {
            'enterprise': enterprise,
            'branch': from_branch,
            'date': date,
            'sales': sales,
            'bill_no': '000',
            'method': 'transfer',
            'employee': request.user.employee.id
        }

        purchase_data = {
            'enterprise': enterprise,
            'branch': to_branch,
            'date': date,
            'purchase': purchase,
            'bill_no': '000',
            'method': 'transfer',
            'employee': request.user.employee.id
        }
        # sale_transaction = SalesTransactionSerializer().create({
        #     'enterprise': enterprise,
        #     'branch': from_branch,
        #     'date': date,
        #     'sales': sales,
        #     'bill_no': 'transfer',
        #     'method': 'transfer',
        # })

        # purchase_transaction = PurchaseTransactionSerializer().create({
        #     'enterprise': enterprise,
        #     'branch': to_branch,
        #     'date': date,
        #     'purchase': purchase,
        #     'bill_no': 'transfer',
        #     'method': 'transfer',
        # })

        sales_transaction_serializer = SalesTransactionSerializer(data=sales_data)
        purchase_transaction_serializer = PurchaseTransactionSerializer(data=purchase_data)

        if sales_transaction_serializer.is_valid(raise_exception=True) and purchase_transaction_serializer.is_valid(raise_exception=True):
            sales_transaction_serializer.save()
            purchase_transaction_serializer.save()
            return Response(f"Product transferred successfully from {from_branch} to {to_branch}", status=status.HTTP_200_OK)

        return Response(f"Failed to transfer product from {from_branch} to {to_branch}", status=status.HTTP_400_BAD_REQUEST)

class ExpensesView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request, branch=None, pk=None):
        enterprise = request.user.employee.enterprise
        # Single expense fetch
        if pk is not None:
            expense = Expenses.objects.filter(id=pk, enterprise=enterprise).first()
            if not expense:
                return Response({"detail": "Not found"}, status=status.HTTP_404_NOT_FOUND)
            serializer = ExpensesSerializer(expense)
            return Response(serializer.data)
        
        # Fetch both expenses and withdrawals
        expenses = Expenses.objects.filter(enterprise=enterprise)
        withdrawals = Withdrawal.objects.filter(enterprise=enterprise)

        if branch:
            expenses = expenses.filter(branch=branch)
            withdrawals = withdrawals.filter(branch=branch)

        start_date = request.GET.get('start_date')
        end_date = request.GET.get('end_date')
        search = request.GET.get('search')

        if search:
            expenses = expenses.filter(Q(desc__icontains=search) | Q(method__icontains=search))
            withdrawal_query = Q(description__icontains=search)
            if search.isdigit():
                withdrawal_query |= Q(amount=float(search))
            withdrawals = withdrawals.filter(withdrawal_query)

        if start_date and end_date:
            start_date = parse_date(start_date)
            end_date = parse_date(end_date)

    
        if start_date and end_date:
            expenses = expenses.filter(date__range=(start_date, end_date))
            withdrawals = withdrawals.filter(date__range=(start_date, end_date))
        elif start_date and not end_date:
            expenses = expenses.filter(date__gte=start_date)
            withdrawals = withdrawals.filter(date__gte=start_date)
        elif not start_date and end_date:
            expenses = expenses.filter(date__lte=end_date)
            withdrawals = withdrawals.filter(date__lte=end_date)

        # Combine expenses and withdrawals into a single list
        expenses_data = []
        for exp in expenses:
            expenses_data.append({
                'id': exp.id,
                'date': exp.date,
                'amount': exp.amount,
                'method': exp.method,
                'desc': exp.desc,
                'employee_name': exp.employee.user.name if exp.employee else None,
                'type': 'Expense'
            })
        
        for wit in withdrawals:
            expenses_data.append({
                'id': wit.id,
                'date': wit.date,
                'amount': wit.amount,
                'method': 'N/A',  # Withdrawals don't have method
                'desc': wit.description or 'Withdrawal',
                'employee_name': wit.employee.user.name if wit.employee else None,
                'type': 'Withdrawal'
            })
        
        # Sort combined list by date (descending) and id
        expenses_data.sort(key=lambda x: (x['date'], x['id']), reverse=True)

        # Paginate combined results. PageNumberPagination builds absolute next/
        # previous links that keep the active search/date filters intact.
        paginator = PageNumberPagination()
        paginator.page_size = 5
        page = paginator.paginate_queryset(expenses_data, request)
        if page is None:
            return Response({"detail": "Invalid page."}, status=status.HTTP_404_NOT_FOUND)

        response = paginator.get_paginated_response(page)
        response.data['total_pages'] = paginator.page.paginator.num_pages
        response.data['page'] = paginator.page.number
        return response

    def post(self,request):

        data = request.data 
        user = request.user
        enterprise = user.employee.enterprise
        data['enterprise'] = enterprise.id 
        # Record who created the expense for consistency with other flows
        data['employee'] = getattr(user, 'employee', None).id
        serializer = ExpensesSerializer(data=data)
        if serializer.is_valid(raise_exception=True):
            serializer.save()
            return Response(serializer.data)
        return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)

    def patch(self,request,pk):
        data = request.data 
        user = request.user
        enterprise = user.employee.enterprise
        role = request.user.employee.role
        if role != "Admin":
            return Response("Unauthorized", status=status.HTTP_403_FORBIDDEN)
        expense = Expenses.objects.get(id=pk, enterprise=enterprise)
        serializer = ExpensesSerializer(expense,data=data,partial=True)
        if serializer.is_valid():
            serializer.save()
            return Response(serializer.data)
        return Response(serializer.errors)

    
    def delete(self,request,pk):
        role = request.user.employee.role
        enterprise = request.user.employee.enterprise
        if role != "Admin":
            return Response("Unauthorized", status=status.HTTP_403_FORBIDDEN)
        expense = Expenses.objects.get(id=pk, enterprise=enterprise)
        expense.delete()
        return Response("Deleted", status=status.HTTP_204_NO_CONTENT)
        

class ExpensesReportView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request, branch=None):
        """Return expense + withdrawal rows plus a summary object (last element)."""
        enterprise = request.user.employee.enterprise
        start_date = request.GET.get('start_date')
        end_date = request.GET.get('end_date')
        search = request.GET.get('search')

        expenses = Expenses.objects.filter(enterprise=enterprise)
        withdrawals = Withdrawal.objects.filter(enterprise=enterprise)
        if branch:
            expenses = expenses.filter(branch=branch)
            withdrawals = withdrawals.filter(branch=branch)

        # Apply search filter
        if search:
            expenses = expenses.filter(Q(desc__icontains=search) | Q(method__icontains=search))
            withdrawal_query = Q(description__icontains=search)
            if search.isdigit():
                withdrawal_query |= Q(amount=float(search))
            withdrawals = withdrawals.filter(withdrawal_query)

        # Apply date filters
        if start_date and end_date:
            sd = parse_date(start_date)
            ed = parse_date(end_date)
            if sd and ed:
                expenses = expenses.filter(date__range=(sd, ed))
                withdrawals = withdrawals.filter(date__range=(sd, ed))
        elif start_date and not end_date:
            sd = parse_date(start_date)
            if sd:
                expenses = expenses.filter(date__gte=sd)
                withdrawals = withdrawals.filter(date__gte=sd)
        elif not start_date and end_date:
            ed = parse_date(end_date)
            if ed:
                expenses = expenses.filter(date__lte=ed)
                withdrawals = withdrawals.filter(date__lte=ed)

        # Default to today's expenses/withdrawals when no filters/search provided
        if not search and not start_date and not end_date:
            today = timezone.localdate()
            expenses = expenses.filter(date=today)
            withdrawals = withdrawals.filter(date=today)

        expenses = expenses.order_by('date', 'id')
        withdrawals = withdrawals.order_by('date', 'id')

        count = len(expenses) + len(withdrawals)
        total_expenses = 0
        cash_expenses = 0
        cheque_expenses = 0
        transfer_expenses = 0
        total_withdrawals = 0

        rows = []
        for exp in expenses:
            amt = exp.amount or 0
            total_expenses += amt
            if exp.method == 'cash':
                cash_expenses += amt
            elif exp.method == 'cheque':
                cheque_expenses += amt
            elif exp.method == 'transfer':
                transfer_expenses += amt

            rows.append({
                'id': exp.id,
                'date': exp.date,
                'method': exp.method,
                'amount': amt,
                'desc': exp.desc,
                'employee_name': exp.employee.user.name if exp.employee else None,
                'type': 'Expense',
            })

        for wit in withdrawals:
            amt = wit.amount or 0
            total_withdrawals += amt

            rows.append({
                'id': wit.id,
                'date': wit.date,
                'method': 'N/A',  # Withdrawals don't have method
                'amount': amt,
                'desc': wit.description or 'Withdrawal',
                'employee_name': wit.employee.user.name if wit.employee else None,
                'type': 'Withdrawal',
            })

        rows.sort(key=lambda x: (x['date'], x['id']))

        rows.append({
            'count': count,
            'total_expenses': total_expenses,
            'cash_expenses': cash_expenses,
            'cheque_expenses': cheque_expenses,
            'transfer_expenses': transfer_expenses,
            'total_withdrawals': total_withdrawals,
        })

        return Response(rows)


class WithdrawalView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request, branch=None, pk=None):
        enterprise = request.user.employee.enterprise
        if pk is not None:
            withdrawal = Withdrawal.objects.filter(id=pk, enterprise=enterprise).first()
            if not withdrawal:
                return Response({"detail": "Not found"}, status=status.HTTP_404_NOT_FOUND)
            return Response(WithdrawalSerializer(withdrawal).data)

        withdrawals = Withdrawal.objects.filter(enterprise=enterprise)
        if branch:
            withdrawals = withdrawals.filter(branch=branch)

        # Filters
        start_date = request.GET.get('start_date')
        end_date = request.GET.get('end_date')
        search = request.GET.get('search')  # amount search

        if search:
            if search.isdigit():
                withdrawals = withdrawals.filter(amount=float(search))
            withdrawals = withdrawals.filter(description__icontains=search)

        if start_date and end_date:
            sd = parse_date(start_date)
            ed = parse_date(end_date)
            if sd and ed:
                withdrawals = withdrawals.filter(date__range=(sd, ed))
        elif start_date and not end_date:
            sd = parse_date(start_date)
            if sd:
                withdrawals = withdrawals.filter(date__gte=sd)
        elif end_date and not start_date:
            ed = parse_date(end_date)
            if ed:
                withdrawals = withdrawals.filter(date__lte=ed)

        withdrawals = withdrawals.order_by('-date', '-id')

        paginator = PageNumberPagination()
        paginator.page_size = 5
        page = paginator.paginate_queryset(withdrawals, request)
        if page is None:
            return Response({"detail": "Invalid page."}, status=status.HTTP_404_NOT_FOUND)
        serializer = WithdrawalSerializer(page, many=True)
        response = paginator.get_paginated_response(serializer.data)
        response.data['total_pages'] = paginator.page.paginator.num_pages
        response.data['page'] = paginator.page.number
        return response

    def post(self, request):
        data = request.data.copy()
        user = request.user
        enterprise = user.employee.enterprise
        data['enterprise'] = enterprise.id
        data['employee'] = getattr(user, 'employee', None).id if getattr(user, 'employee', None) else None
        serializer = WithdrawalSerializer(data=data)
        if serializer.is_valid(raise_exception=True):
            serializer.save()
            return Response(serializer.data, status=status.HTTP_201_CREATED)
        return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)

    def patch(self, request, pk):
        enterprise = request.user.employee.enterprise
        role = request.user.employee.role
        if role != "Admin":
            return Response("Unauthorized", status=status.HTTP_403_FORBIDDEN)
        withdrawal = Withdrawal.objects.filter(id=pk, enterprise=enterprise).first()
        if not withdrawal:
            return Response({"detail": "Not found"}, status=status.HTTP_404_NOT_FOUND)
        serializer = WithdrawalSerializer(withdrawal, data=request.data, partial=True)
        if serializer.is_valid():
            serializer.save()
            return Response(serializer.data)
        return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)

    def delete(self, request, pk):
        enterprise = request.user.employee.enterprise
        role = request.user.employee.role
        if role != "Admin":
            return Response("Unauthorized", status=status.HTTP_403_FORBIDDEN)
        withdrawal = Withdrawal.objects.filter(id=pk, enterprise=enterprise).first()
        if not withdrawal:
            return Response({"detail": "Not found"}, status=status.HTTP_404_NOT_FOUND)
        withdrawal.delete()
        return Response(status=status.HTTP_204_NO_CONTENT)

class WithdrawalReportView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request, branch=None):
        enterprise = request.user.employee.enterprise
        start_date = request.GET.get('start_date')
        end_date = request.GET.get('end_date')
        search = request.GET.get('search')

        withdrawals = Withdrawal.objects.filter(enterprise=enterprise)
        if branch:
            withdrawals = withdrawals.filter(branch=branch)

        if search:
            withdrawals = withdrawals.filter(description__icontains=search)
            if search.isdigit():
                withdrawals = withdrawals.filter(amount=float(search))

        if start_date and end_date:
            sd = parse_date(start_date); ed = parse_date(end_date)
            if sd and ed:
                withdrawals = withdrawals.filter(date__range=(sd, ed))
        elif start_date and not end_date:
            sd = parse_date(start_date); withdrawals = withdrawals.filter(date__gte=sd) if sd else withdrawals
        elif end_date and not start_date:
            ed = parse_date(end_date); withdrawals = withdrawals.filter(date__lte=ed) if ed else withdrawals

        if not search and not start_date and not end_date:
            withdrawals = withdrawals.filter(date=timezone.localdate())

        withdrawals = withdrawals.order_by('date', 'id')

        total = 0
        count = withdrawals.count()
        rows = []
        for w in withdrawals:
            amt = w.amount or 0
            total += amt
            rows.append({
                'id': w.id,
                'date': w.date,
                'amount': amt,
                'description': w.description,
                'employee_name': w.employee.user.name if w.employee else None,
            })
        rows.append({
            'count': count,
            'total_withdrawals': total,
        })
        return Response(rows)


def build_income_expense_report(enterprise, branch, report_start_date, report_end_date):
    """Build the income-expense report for a date range.

    Starts from the closing cash of the day before ``report_start_date``. If that day was
    never closed, the range is extended back to the day after the last closing cash.
    """
    total_cash_income = 0
    total_online_income = 0
    total_card_income = 0
    total_fonepay_income = 0
    total_cash_expense = 0
    total_online_expense = 0
    total_card_expense = 0
    total_income = 0
    total_expense = 0
    total_withdrawal = 0
    # Sales
    message = None
    closing_cash = ClosingCash.objects.filter(enterprise=enterprise, branch=branch,date=report_start_date - timedelta(days=1))
    closing_cash = closing_cash.order_by('-date', '-id')  # Get the latest closing cash before the report start date
    if closing_cash.exists() == False:
        closing_cash = ClosingCash.objects.filter(enterprise=enterprise,branch=branch, date__lte=report_start_date).order_by('-date').first()
        if closing_cash and closing_cash.date == report_start_date:
            message =f"Your cash was already closed for the report start date of {report_start_date}."
        elif closing_cash:
            required_date = closing_cash.date + timedelta(days=1)
            message= f"Your closing cash for the previous date was not set. Now using the last closing cash of {closing_cash.date} to generate the report. The generated report will start from {required_date}."
            report_start_date = required_date
    else:
        closing_cash = closing_cash.first()
    sales = SalesTransaction.objects.filter(enterprise=enterprise,branch=branch, date__range=(report_start_date, report_end_date))
    sales = sales.exclude(method='transfer')
    if branch:
        sales = sales.filter(branch=branch)
    list1=[]
    for sale in sales:
        desc = ""
        if sale.is_sale_exchange:
            desc += "Sale Exchange for balance amounting to " + str(sale.exchange_previous_balance) + ". \nTotal: " + str(sale.total_amount) + ". \t Prev: " + str(sale.exchange_previous_balance) + ". \t Exceeding: " + str(sale.exchange_exceeded_amount) + ". \nProducts: "
        for s in sale.sales.all():
            desc += f"{s.product.name} (x{s.quantity}), \n "
        sale.description = desc.rstrip(", ")      
        list1.append({
            'id': sale.id,
            'bill_no': sale.bill_no,
            'net_amount': sale.amount_paid,
            'description': sale.description,
            'remark': sale.remark,
            'method': sale.method,
            'cash_amount': sale.cash_amount,
            'card_amount': sale.card_amount,
            'online_amount': sale.online_amount,
            'fonepay_amount': sale.fonepay_amount,
            'type': 'Sale',
            'date': sale.date
        })
        total_cash_income += sale.cash_amount or 0
        total_card_income += sale.card_amount or 0
        total_online_income += sale.online_amount or 0
        total_fonepay_income += sale.fonepay_amount or 0
        total_income += sale.amount_paid or 0

    orders = Order.objects.filter(enterprise=enterprise, received_date__range=(report_start_date, report_end_date))
    if branch:
        orders = orders.filter(branch=branch)
    for order in orders:
        desc = "Order's Advanced Payment for: "
        for o in order.items.all():
            desc += f"{o.item}), \n "
        order.description = desc.rstrip(", ")
        method = order.effective_advance_method
        list1.append({
            'id': order.id,
            'bill_no': order.bill_no,
            'net_amount': order.advance_received,
            'description': order.description,
            'method': method,
            'type': 'Order',
            'status': order.status,
            'date': order.received_date
        })
        if method == 'cash':
            total_cash_income += order.advance_received or 0
        elif method == 'card':
            total_card_income += order.advance_received or 0
        elif method == 'online':
            total_online_income += order.advance_received or 0
        elif method == 'fonepay':
            total_fonepay_income += order.advance_received or 0
        elif method == 'mixed':
            total_cash_income += order.cash_advance or 0
            total_card_income += order.card_advance or 0
            total_online_income += order.online_advance or 0
            total_fonepay_income += order.fonepay_advance or 0
        total_income += order.advance_received or 0

    remaining_payment_orders = Order.objects.filter(enterprise=enterprise, remaining_received_date__range=(report_start_date, report_end_date))
    if branch:
        remaining_payment_orders = remaining_payment_orders.filter(branch=branch)

    for order in remaining_payment_orders:
        desc = "Order's Remaining Payment for: "
        for o in order.items.all():
            desc += f"{o.item}), \n "
        order.description = desc.rstrip(", ")
        method = order.effective_remaining_method
        list1.append({
            'id': order.id,
            'bill_no': order.bill_no,
            'net_amount': order.remaining_received,
            'description': order.description,
            'method': method,
            'type': 'Order',
            'status': order.status,
            'date': order.remaining_received_date
        })
        if method == 'cash':
            total_cash_income += order.remaining_received or 0
        elif method == 'card':
            total_card_income += order.remaining_received or 0
        elif method == 'online':
            total_online_income += order.remaining_received or 0
        elif method == 'fonepay':
            total_fonepay_income += order.remaining_received or 0
        elif method == 'mixed':
            total_cash_income += order.cash_remaining or 0
            total_card_income += order.card_remaining or 0
            total_online_income += order.online_remaining or 0
            total_fonepay_income += order.fonepay_remaining or 0
        total_income += order.remaining_received or 0

    dts = DebtorTransaction.objects.filter(enterprise=enterprise, date__range=(report_start_date, report_end_date))
    if branch:
        dts = dts.filter(branch=branch)

    for dt in dts:
        if dt.method == 'credit':
            continue
        list1.append({
            'id': dt.id,
            'bill_no': 'Debtor Transaction',
            'net_amount': dt.amount,
            'description': f"Debtor Transaction for {dt.debtor.name}: {dt.desc}",
            'method': dt.method,
            'date': dt.date,
            'type': 'Debtor Transaction',
        })
        if dt.method == 'cash':
            if dt.amount > 0:
                total_cash_income += dt.amount or 0
            else:
                total_cash_expense += -dt.amount or 0
        elif dt.method == 'card':
            if dt.amount > 0:
                total_card_income += dt.amount or 0
            else:
                total_card_expense += -dt.amount or 0
        elif dt.method == 'online':
            if dt.amount > 0:
                total_online_income += dt.amount or 0
            else:
                total_online_expense += -dt.amount or 0
        if dt.amount > 0:
            total_income += dt.amount or 0
        else:
            total_expense += -dt.amount or 0

    expenses = Expenses.objects.filter(enterprise=enterprise, date__range=(report_start_date, report_end_date))
    if branch:
        expenses = expenses.filter(branch=branch)
    for exp in expenses:
        list1.append({
            'id': exp.id,
            'bill_no': 'Expense',
            'net_amount': -exp.amount,
            'description': f"{exp.desc}",
            'method': exp.method,
            'type': 'Expense',
            'date': exp.date
        })
        if exp.method == 'cash':
            total_cash_expense += exp.amount or 0
        elif exp.method == 'card':
            total_card_expense += exp.amount or 0
        elif exp.method == 'online':
            total_online_expense += exp.amount or 0
        total_expense += exp.amount or 0

    withdrawals = Withdrawal.objects.filter(enterprise=enterprise, date__range=(report_start_date, report_end_date))
    if branch:
        withdrawals = withdrawals.filter(branch=branch)
    for wd in withdrawals:
        withdrawer = wd.employee.user.name if wd.employee else 'Unknown'
        list1.append({
            'id': wd.id,
            'bill_no': 'Withdrawal',
            'net_amount': -wd.amount,
            'description': f"{wd.description} (By {withdrawer})" if wd.description else f"Withdrawal by {withdrawer}",
            'method': 'N/A',
            'type': 'Withdrawal',
            'date': wd.date
        })
        total_withdrawal += wd.amount or 0
    
    sort_order = {
        "cash" : 1,
        "card" : 2,
        "online" : 3,
        "fonepay" : 4,
        "mixed" : 5,
        "credit" : 6,
        "loyalty":7,
        "N/A" : 8,
        "transfer": 9,
        "cheque": 10,
    }
    unknown_priority = len(sort_order) + 1
    net_cash_in_hand = (closing_cash.amount if closing_cash else 0) + total_cash_income - total_cash_expense - total_withdrawal
    list1.sort(key=lambda x: (
        x["date"],              # 1st: date (ascending)
        sort_order.get(x["method"], unknown_priority)   # 2nd: type priority
    ))

    report = {
        'transactions' : list1,
        'total_cash_income': total_cash_income,
        'total_cash_expense': total_cash_expense,
        'total_online_income': total_online_income,
        'total_online_expense': total_online_expense,
        'total_card_income': total_card_income,
        'total_card_expense': total_card_expense,
        'total_fonepay_income': total_fonepay_income,
        'previous_closing_cash': closing_cash.amount if closing_cash else 0,
        'net_cash_in_hand': net_cash_in_hand,
        'total_income': total_income,
        'total_expense': total_expense,
        'total_withdrawal': total_withdrawal,
    }
    if message:
        report['message'] = message
    return report


class IncomeExpenseReportView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request, branch=None):
        employee = request.user.employee
        enterprise = employee.enterprise
        role = getattr(employee, 'role', 'Employee')
        employee_branch = employee.branch_id if getattr(employee, 'branch', None) else None

        if role != 'Admin':
            if branch is not None:
                try:
                    branch_id_int = int(branch)
                except (ValueError, TypeError):
                    branch_id_int = branch
                if employee_branch is None or branch_id_int != employee_branch:
                    from rest_framework import status
                    return Response({'error': 'You do not have permission to view this branch report.'},
                                    status=status.HTTP_403_FORBIDDEN)
            branch = employee_branch

        start_date = request.GET.get('start_date')
        end_date = request.GET.get('end_date')
        if start_date:
            report_start_date = parse_date(start_date)
        else:
            report_start_date = timezone.localdate()

        if end_date:
            report_end_date = parse_date(end_date)
        else:
            report_end_date = timezone.localdate()
        return Response(build_income_expense_report(enterprise, branch, report_start_date, report_end_date))


# ── Trim helper ───────────────────────────────────────────────────────────────
 
def trim_todays_sales(branch, date):
    """
    For a given branch and date:
      1. Hide ALL transactions above 7k
      2. If still over the daily target, randomly shuffle & trim the rest
    Daily target is a gaussian random value centered around 15k (range 8k–25k).
    """
    MAX_TXN     = 7000
    daily_target = round(max(8000, min(25000, random.gauss(15000, 3000))), 2)
    print(f"Daily target: {daily_target}")
 
    days_sales = list(
        SalesTransaction.objects.filter(
            date=date, branch=branch, hidden=False
        )
    )
    total = sum(s.amount_paid or 0 for s in days_sales)
 
    # Already under target — nothing to do
    if total <= daily_target:
        return {
            "daily_target": daily_target,
            "total_before": total,
            "total_after":  total,
            "hidden":       0,
        }
 
    to_hide       = []
    running_total = total
 
    # Step 1 — Hide all transactions above MAX_TXN
    for sale in days_sales:
        if (sale.amount_paid or 0) > MAX_TXN:
            to_hide.append(sale.id)
            running_total -= (sale.amount_paid or 0)
 
    # Step 2 — Still over target? Shuffle & trim the rest
    if running_total > daily_target:
        remaining = [s for s in days_sales if s.id not in set(to_hide)]
        random.shuffle(remaining)
 
        for sale in remaining:
            if running_total <= daily_target:
                break
            to_hide.append(sale.id)
            running_total -= (sale.amount_paid or 0)
 
    if to_hide:
        print("Hiding transactions with IDs: ", to_hide)
        SalesTransaction.objects.filter(id__in=to_hide).update(hidden=True)
 
    return {
        "daily_target": daily_target,
        "total_before": total,
        "total_after":  running_total,
        "hidden":       len(to_hide),
    }
 
 
# ── View ──────────────────────────────────────────────────────────────────────
 


class ClosingCashView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request):
        """Create or update today's closing cash for a branch. Admin only.

        Request body expects: { "branch": <branch_id>, "amount": <float> }
        Enterprise is inferred from the authenticated user. Date auto-populates.
        If a ClosingCash already exists for today for the branch+enterprise it will be updated.
        Returns the serialized ClosingCash object.
        """
        if request.user.employee.role != 'Admin':
            return Response({"detail": IsAdminRole.message}, status=status.HTTP_403_FORBIDDEN)
        enterprise = request.user.employee.enterprise
        branch_id = request.data.get('branch')
        amount = request.data.get('amount')
        if branch_id is None or amount is None:
            return Response({"detail": "branch and amount are required"}, status=status.HTTP_400_BAD_REQUEST)
        branch_obj = Branch.objects.filter(id=branch_id, enterprise=enterprise).first()
        if not branch_obj:
            return Response({"detail": "Branch not found"}, status=status.HTTP_404_NOT_FOUND)
        today = timezone.localdate()
        closing_cash = ClosingCash.objects.filter(enterprise=enterprise, branch=branch_obj, date=today).first()
        if closing_cash:
            closing_cash.amount = amount
            closing_cash.save()
            serializer = ClosingCashSerializer(closing_cash)
            return Response(serializer.data, status=status.HTTP_200_OK)
        # Do not pass date; model auto_populates via auto_now_add.
        serializer = ClosingCashSerializer(data={
            'enterprise': enterprise.id,
            'branch': branch_obj.id,
            'amount': amount,
            'date': today,  # explicitly provide date as requested
        })
        if serializer.is_valid():
            serializer.save()

            # trim_todays_sales(branch=branch_obj, date=today)
            return Response(serializer.data, status=status.HTTP_201_CREATED)
        return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)

    def get(self, request):
        """Optional helper: fetch today's closing cash for a branch (branch query param)."""
        enterprise = request.user.employee.enterprise
        branch_id = request.GET.get('branch')
        today = timezone.localdate()
        qs = ClosingCash.objects.filter(enterprise=enterprise, date=today)
        if branch_id:
            qs = qs.filter(branch_id=branch_id)
        serializer = ClosingCashSerializer(qs, many=True)
        return Response(serializer.data)


class YesterdayClosingCashView(APIView):
    """Preview (GET) and approve (POST) yesterday's closing cash for a branch. Admin only.

    The amount is always calculated here from transactions dated up to yesterday, so
    anything already entered today is left out.
    """
    permission_classes = [IsAdminRole]

    def _load(self, request, branch_id):
        """Return (branch, yesterday, error_response)."""
        branch = Branch.objects.filter(id=branch_id, enterprise=request.user.employee.enterprise).first()
        if not branch:
            return None, None, Response({"detail": "Branch not found"}, status=status.HTTP_404_NOT_FOUND)
        return branch, timezone.localdate() - timedelta(days=1), None

    def get(self, request, branch):
        branch, yesterday, error = self._load(request, branch)
        if error:
            return error
        existing = ClosingCash.objects.filter(
            enterprise=branch.enterprise, branch=branch, date=yesterday).order_by('-id').first()
        if existing:
            return Response({'date': yesterday, 'approved': True, 'amount': existing.amount})
        report = build_income_expense_report(branch.enterprise, branch.id, yesterday, yesterday)
        return Response({
            'date': yesterday,
            'approved': False,
            'amount': report['net_cash_in_hand'],
            'message': report.get('message'),
        })

    @transaction.atomic
    def post(self, request, branch):
        branch, yesterday, error = self._load(request, branch)
        if error:
            return error
        # Lock the branch so a double click cannot store two closing cash rows
        Branch.objects.select_for_update().get(pk=branch.pk)
        if ClosingCash.objects.filter(enterprise=branch.enterprise, branch=branch, date=yesterday).exists():
            return Response({"detail": "Yesterday is already approved."}, status=status.HTTP_409_CONFLICT)
        report = build_income_expense_report(branch.enterprise, branch.id, yesterday, yesterday)
        closing_cash = ClosingCash.objects.create(
            enterprise=branch.enterprise, branch=branch, amount=report['net_cash_in_hand'])
        # auto_now_add forces today's date on create, so the date has to be set afterwards
        closing_cash.date = yesterday
        closing_cash.save(update_fields=['date'])
        return Response(ClosingCashSerializer(closing_cash).data, status=status.HTTP_201_CREATED)


class NCMReport(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request, branch=None):
        """Return a statement for the enterprise's NCM account.

        The logic is essentially a copy of :class:`DebtorStatementView` but
        operates on the ``NCM`` / ``NCMTransaction`` models.  We allow an
        optional ``branch`` path parameter so the frontend can view statements
        branch‑wise (the user asked for a branch column on the page).
        """

        enterprise = request.user.employee.enterprise
        ncm = NCM.objects.filter(enterprise=enterprise, branch=branch).first()
        # if there is no NCM record for the enterprise we cannot proceed
        if not ncm:
            return Response("NCM not found", status=status.HTTP_404_NOT_FOUND)

        # transactions should be filtered by the base NCM object (there should
        # only be one per enterprise) but also optionally by branch
        ncm_transactions = NCMTransaction.objects.filter(enterprise=enterprise, ncm=ncm)
        print("Initial NCM transactions count: ", ncm_transactions.count())
        # if branch:
        #     ncm_transactions = ncm_transactions.filter(branch=branch)

        if not ncm:
            return Response("NCM not found", status=status.HTTP_404_NOT_FOUND)

        start_date = request.GET.get('start_date')
        end_date = request.GET.get('end_date')

        if start_date and end_date:
            start_date = parse_date(start_date)
            end_date = parse_date(end_date)

    
        if start_date and end_date:
            ncm_transactions = ncm_transactions.filter(
                date__range=(start_date, end_date)
            )
        elif start_date and not end_date:
            ncm_transactions = ncm_transactions.filter(
                date__gte=start_date
            )
        elif not start_date and end_date:
            ncm_transactions = ncm_transactions.filter(
                date__lte=end_date
            )

        ncm_transactions = ncm_transactions.order_by('date','id')
        ncm_data = NCMSerializer(ncm).data
        # include human readable branch name for frontend convenience
        branch_name = None
        if branch:
            try:
                branch_obj = Branch.objects.get(id=branch)
                branch_name = branch_obj.name
            except Branch.DoesNotExist:
                branch_name = None
        else:
            # if the NCM object itself has a branch set use that
            branch_name = ncm.branch.name if ncm.branch else None
        if branch_name:
            ncm_data['branch_name'] = branch_name
        # Calculate previous due when a start_date is provided
        previous_due = 0
        if start_date:
            prev_sum = NCMTransaction.objects.filter(
                enterprise=enterprise,
                ncm=ncm,
                date__lt=start_date
            ).aggregate(total=Sum('amount'))['total'] or 0
            # running business logic: due decreases by amount so opening due
            # is negative of the sum of prior amounts
            previous_due = -float(prev_sum)
            ncm_data['previous_due'] = previous_due
        ncmts = NCMTransactionSerializer(ncm_transactions, many=True).data
        return Response({'ncm_data': ncm_data, 'ncm_transactions': ncmts})
    
