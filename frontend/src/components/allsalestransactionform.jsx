"use client";

import React, { useState, useEffect, useRef, useCallback } from "react";
import useAxios from "@/utils/useAxios";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { PlusCircle, Trash2, Check, ChevronsUpDown, Menu } from "lucide-react";
import { useLocation, useNavigate } from "react-router-dom";
import { cn } from "@/lib/utils";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { useParams } from "react-router-dom";
import Sidebar from "@/components/allsidebar";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableHeader,
  TableRow,
  TableHead,
  TableBody,
  TableCell,
  TableFooter,
} from "@/components/ui/table";
import { ScrollArea } from "@/components/ui/scroll-area";
import NewProductDialog from "@/components/newProductDialog"; // Adjust the path as needed
import { Checkbox } from "@/components/ui/checkbox";

function AllSalesTransactionForm({ isExchange = false, isEdit = false }) {
  const api = useAxios();
  const { branchId, salesId } = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  const exchangeContext = isExchange ? location.state || {} : {};
  const [formData, setFormData] = useState({
    date: new Date().toISOString().split("T")[0],
    phone_number: isExchange
      ? String(exchangeContext?.phone_number || "").trim()
      : "",
    bill_no: "",
    remark: "",
    branch: branchId, // New branch field added to state
    sales: [
      {
        product: "",
        unit_price: "",
        quantity: "",
        discount_type: "percent",
        discount_value: "",
        line_subtotal: "",
        total_price: "",
      },
    ],
    method: "cash",
    is_ncm: false,
    prepaid: false,
    prepaid_target: "online",
    delivery_charge: "",
    cod_amount: "",
    debtor: "", // New field for debtor's name
    amount_paid: null,
    amount_received: "", // separate field for cash received used only for change display
    credited_amount: "",
    // Write-off amount to reduce payable total (not sent as total_amount)
    writeoff: 0,
    // Mixed payment breakdown
    cash_amount: "",
    card_amount: "",
    online_amount: "",
    fonepay_amount: "",
  });
  const [products, setProducts] = useState([]);
  const [brands, setBrands] = useState([]);
  const [loading, setLoading] = useState(true);
  const [vendors, setVendors] = useState([]); // New state for vendors
  const [error, setError] = useState(null);
  const [showNewProductDialog, setShowNewProductDialog] = useState(false);
  const [showNewBrandDialog, setShowNewBrandDialog] = useState(false);
  const [newProductData, setNewProductData] = useState({
    name: "",
    brand: "",
    selling_price: "",
    cost_price: "",
    branch: branchId,
  });
  const [newBrandName, setNewBrandName] = useState("");
  const [openProduct, setOpenProduct] = useState(
    Array(formData.sales.length).fill(false),
  );
  const [subLoading, setSubLoading] = useState(false);
  const [nextBill, setNextBill] = useState("");
  const [customerTotal, setCustomerTotal] = useState("");
  const [customerName, setCustomerName] = useState("");
  const [customerEligibleForDiscount, setCustomerEligibleForDiscount] =
    useState(false);
  const [customerLoyaltyPoints, setCustomerLoyaltyPoints] = useState(0);
  const [useLoyaltyPoints, setUseLoyaltyPoints] = useState(false);
  const [checkingCustomer, setCheckingCustomer] = useState(false);
  const [customerCheckMessage, setCustomerCheckMessage] = useState("");
  const [showNewCustomerDialog, setShowNewCustomerDialog] = useState(false);
  const [originalSaleMethod, setOriginalSaleMethod] = useState(null); // Track original method from edit load
  const [newCustomerData, setNewCustomerData] = useState({
    customer_name: "",
    phone_number: "",
  });
  const [openBrand, setOpenBrand] = useState(false);
  const [debtors, setDebtors] = useState([]); // New state for debtors

  // New states for branch selection – these mimic your purchase form
  const [branch, setBranch] = useState([]);
  const [userBranch, setUserBranch] = useState({});

  // Computed fields
  const [subtotal, setSubtotal] = useState(0);
  const [totalDiscount, setTotalDiscount] = useState(0);
  const [totalAmount, setTotalAmount] = useState(0);

  const [showNewDebtorDialog, setShowNewDebtorDialog] = useState(false);
  const [newDebtorData, setNewDebtorData] = useState({
    name: "",
    phone_number: "",
    due: "",
    branch: branchId, // Assuming debtor belongs to the same branch
  });
  const [openDebtor, setOpenDebtor] = useState(false);
  const [payable, setPayable] = useState(0);
  const [paymentToast, setPaymentToast] = useState("");

  // Settings dialog & master discount state
  const [showSettingsDialog, setShowSettingsDialog] = useState(false);
  const [masterDiscount, setMasterDiscount] = useState(""); // percentage string 0-100
  const [showPaymentDialog, setShowPaymentDialog] = useState(false);
  const exchangePhoneCheckedRef = useRef(false);

  const previousBalance = Math.max(
    0,
    Number(exchangeContext?.previous_balance) || 0,
  );
  const exchangeAppliedAmount = isExchange
    ? Math.min(totalAmount, previousBalance)
    : 0;
  const exchangeExceededAmount = isExchange
    ? Math.max(0, totalAmount - previousBalance)
    : 0;
  const exchangeRemainingBalance = isExchange
    ? Math.max(0, previousBalance - totalAmount)
    : 0;
  const paymentTargetAmount = isExchange ? exchangeExceededAmount : totalAmount;
  const loyaltyTargetAmount = parseFloat(totalAmount) || 0;
  const loyaltyAmountIsWhole = Number.isInteger(loyaltyTargetAmount);
  const loyaltyCanCoverTotal =
    !isExchange &&
    !!formData.phone_number &&
    loyaltyTargetAmount > 0 &&
    loyaltyTargetAmount <= (parseFloat(customerLoyaltyPoints) || 0);
  const requiresPaymentInput = !isExchange || exchangeExceededAmount > 0;

  useEffect(() => {
    if (!isEdit && !loyaltyCanCoverTotal && formData.method === "loyalty") {
      setUseLoyaltyPoints(false);
      setFormData((prev) => ({
        ...prev,
        method: "cash",
      }));
    }
  }, [loyaltyCanCoverTotal, formData.method]);

  // Simplified writeoff: totalAmount - amount_paid (clamped at 0) for non-mixed/non-credit.
  useEffect(() => {
    if (formData.method === "mixed" || formData.method === "credit") return;
    const paid = parseFloat(formData.amount_paid) || 0;
    setFormData((prev) => ({
      ...prev,
      writeoff: Math.max(0, paymentTargetAmount - paid),
    }));
  }, [formData.amount_paid, formData.method, paymentTargetAmount]);

  const [change, setChange] = useState(0);

  // Remove previous payable override; payable shown only for mixed & credit (internally).

  useEffect(() => {
    if (formData.method === "credit") {
      setChange("0.00");
      return;
    }
    if (formData.method === "mixed") {
      const sum =
        (parseFloat(formData.cash_amount) || 0) +
        (parseFloat(formData.card_amount) || 0) +
        (parseFloat(formData.online_amount) || 0) +
        (parseFloat(formData.fonepay_amount) || 0);
      setChange(Math.max(0, sum - paymentTargetAmount).toFixed(2));
      return;
    }
    const received = parseFloat(formData.amount_received) || 0;
    const paid = parseFloat(formData.amount_paid) || 0;
    setChange(Math.max(0, received - paid).toFixed(2));
  }, [
    formData.amount_received,
    formData.cash_amount,
    formData.card_amount,
    formData.online_amount,
    formData.fonepay_amount,
    formData.method,
    paymentTargetAmount,
    formData.amount_paid,
  ]);

  useEffect(() => {
    if (!isExchange || exchangeExceededAmount > 0) {
      return;
    }

    setFormData((prev) => {
      if (
        prev.method === "cash" &&
        (parseFloat(prev.amount_paid) || 0) === 0 &&
        (parseFloat(prev.cash_amount) || 0) === 0 &&
        (parseFloat(prev.online_amount) || 0) === 0 &&
        (parseFloat(prev.card_amount) || 0) === 0 &&
        (parseFloat(prev.fonepay_amount) || 0) === 0 &&
        (parseFloat(prev.credited_amount) || 0) === 0
      ) {
        return prev;
      }

      return {
        ...prev,
        method: "cash",
        amount_paid: 0,
        cash_amount: 0,
        online_amount: 0,
        card_amount: 0,
        fonepay_amount: 0,
        credited_amount: 0,
        debtor: "",
      };
    });
  }, [isExchange, exchangeExceededAmount]);

  useEffect(() => {
    if (!formData.is_ncm) return;

    const prepaidAmount = formData.prepaid
      ? (parseFloat(totalAmount) || 0) +
        (parseFloat(formData.delivery_charge) || 0)
      : 0;
    const target = formData.prepaid_target || "online";
    const targetMethod = target === "credit" ? "credit" : target;

    setFormData((prev) => {
      const next = {
        ...prev,
        amount_paid: prepaidAmount,
        cash_amount: 0,
        online_amount: 0,
        card_amount: 0,
        fonepay_amount: 0,
        credited_amount: 0,
      };

      if (formData.prepaid) {
        next.method = targetMethod;
        if (target === "cash") next.cash_amount = prepaidAmount;
        else if (target === "online") next.online_amount = prepaidAmount;
        else if (target === "card") next.card_amount = prepaidAmount;
        else if (target === "fonepay") next.fonepay_amount = prepaidAmount;
        else if (target === "credit") next.credited_amount = prepaidAmount;
      }

      return next;
    });
  }, [
    formData.is_ncm,
    formData.prepaid,
    formData.prepaid_target,
    totalAmount,
    formData.delivery_charge,
  ]);

  useEffect(() => {
    const fetchData = async () => {
      try {
        if (isEdit) {
          const [
            productsResponse,
            brandsResponse,
            saleResponse,
            debtorResponse,
            vendorResponse,
          ] = await Promise.all([
            api.get("allinventory/product/branch/" + branchId + "/"),
            api.get("allinventory/brand/branch/" + branchId + "/"),
            api.get(`alltransaction/salestransaction/${salesId}/`),
            api.get("alltransaction/debtors/branch/" + branchId + "/"),
            api.get("alltransaction/vendor/branch/" + branchId + "/"),
          ]);

          setProducts(productsResponse.data);
          setBrands(brandsResponse.data);
          setDebtors(debtorResponse.data);
          setVendors(vendorResponse.data);

          const data = saleResponse.data;
          const mappedSales = data.sales.map((saleLine) => {
            const quantity = parseFloat(saleLine.quantity) || 0;
            const unitPrice = parseFloat(saleLine.unit_price) || 0;
            const lineSubtotal = quantity * unitPrice;
            const discountAmount = parseFloat(saleLine.discount) || 0;

            let discountType = "percent";
            let discountValue = "";

            if (discountAmount > 0 && lineSubtotal > 0) {
              const percent = (discountAmount * 100) / lineSubtotal;
              const roundedPercent = Math.round(percent);
              if (Math.abs(percent - roundedPercent) < 0.01) {
                discountType = "percent";
                discountValue = String(roundedPercent);
              } else {
                discountType = "amount";
                discountValue = discountAmount.toString();
              }
            }

            return {
              product: saleLine.product?.toString() || "",
              unit_price: saleLine.unit_price?.toString() || "",
              quantity: saleLine.quantity?.toString() || "",
              discount_type: discountType,
              discount_value: discountValue,
              line_subtotal: lineSubtotal ? lineSubtotal.toFixed(2) : "",
              total_price: saleLine.total_price?.toString() || "",
            };
          });

          setFormData((prev) => ({
            ...prev,
            date: data.date || prev.date,
            phone_number: data.phone_number?.toString() || "",
            bill_no: data.bill_no?.toString() || "",
            remark: data.remark || "",
            branch: data.branch?.toString() || prev.branch,
            sales: mappedSales.length
              ? mappedSales
              : [
                  {
                    product: "",
                    unit_price: "",
                    quantity: "",
                    discount_type: "percent",
                    discount_value: "",
                    line_subtotal: "",
                    total_price: "",
                  },
                ],
            method: data.method || "cash",
            is_ncm: Boolean(data.is_ncm),
            prepaid: Boolean(data.prepaid),
            prepaid_target: data.prepaid_target || "online",
            delivery_charge: data.delivery_charge?.toString() || "",
            cod_amount: data.cod_amount?.toString() || "",
            debtor: data.debtor ? data.debtor.toString() : "",
            amount_paid: data.amount_paid?.toString() || "",
            amount_received: data.amount_paid?.toString() || "",
            credited_amount: data.credited_amount?.toString() || "",
            cash_amount: data.cash_amount?.toString() || "",
            card_amount: data.card_amount?.toString() || "",
            online_amount: data.online_amount?.toString() || "",
            fonepay_amount: data.fonepay_amount?.toString() || "",
          }));
          // If the saved transaction used loyalty, preserve that state
          if (data.method === "loyalty") {
            setUseLoyaltyPoints(true);
            setOriginalSaleMethod("loyalty");
            setFormData((prev) => ({
              ...prev,
              method: "loyalty",
              amount_paid: 0,
              amount_received: "",
              cash_amount: 0,
              card_amount: 0,
              online_amount: 0,
              fonepay_amount: 0,
            }));
          } else {
            setOriginalSaleMethod(data.method || "cash");
          }
          setOpenProduct(new Array(mappedSales.length || 1).fill(false));
        } else {
          const [
            productsResponse,
            brandsResponse,
            nextBillResponse,
            debtorResponse,
            vendorResponse,
          ] = await Promise.all([
            api.get("allinventory/product/branch/" + branchId + "/"),
            api.get("allinventory/brand/branch/" + branchId + "/"),
            api.get("alltransaction/next-bill-no/"),
            api.get("alltransaction/debtors/branch/" + branchId + "/"), // Fetching debtors
            api.get("alltransaction/vendor/branch/" + branchId + "/"), // Fetching vendors
          ]);
          setProducts(productsResponse.data);
          setBrands(brandsResponse.data);
          setNextBill(nextBillResponse.data.bill_no);
          setDebtors(debtorResponse.data); // Setting debtors data
          setVendors(vendorResponse.data); // Setting vendors data
        }
        setLoading(false);
      } catch (error) {
        setError("Failed to fetch data");
        setLoading(false);
      }
    };

    fetchData();
  }, [branchId, isEdit, salesId]);

  // When nextBill is available, update the formData's bill_no
  useEffect(() => {
    if (!isEdit && nextBill) {
      setFormData((prevFormData) => ({
        ...prevFormData,
        bill_no: nextBill,
      }));
    }
  }, [isEdit, nextBill]);

  //for credited amount calculation

  useEffect(() => {
    if (formData.method === "credit") {
      setFormData((prevFormData) => ({
        ...prevFormData,
        credited_amount: Math.max(
          0,
          paymentTargetAmount - (parseFloat(prevFormData.amount_paid) || 0),
        ),
        writeoff: 0,
      }));
    }
  }, [formData.amount_paid, paymentTargetAmount, formData.method]);

  // New useEffect to fetch branch info – adjust endpoints as needed
  useEffect(() => {
    const fetchBranchData = async () => {
      try {
        const [branchResponse, userBranchResponse] = await Promise.all([
          api.get(`enterprise/branch/${branchId}/`),
          api.get("enterprise/getbranch/"),
        ]);
        setBranch(branchResponse.data);
        setUserBranch(userBranchResponse.data);
      } catch (error) {
        console.error("Error fetching branch data:", error);
      }
    };
    fetchBranchData();
  }, []);

  const addNewDebtor = async () => {
    try {
      const res = await api.post("alltransaction/debtors/", newDebtorData);
      setDebtors((d) => [...d, res.data]);
      setFormData((prev) => ({ ...prev, debtor: res.data.id.toString() }));
      setNewDebtorData({
        name: "",
        phone_number: "",
        due: "",
        branch: branchId,
      });
      setShowNewDebtorDialog(false);
    } catch (err) {
      console.error(err);
      setError("Failed to add debtor");
    }
  };

  const handleChange = (index, e) => {
    const { name, value } = e.target;
    const newSales = [...formData.sales];
    newSales[index] = { ...newSales[index], [name]: value };

    recalcLine(newSales[index]);
    setFormData({ ...formData, sales: newSales });
  };

  const handleDiscountTypeChange = (index, value) => {
    const newSales = [...formData.sales];
    newSales[index] = {
      ...newSales[index],
      discount_type: value,
      discount_value: "",
    };
    recalcLine(newSales[index]);
    setFormData({ ...formData, sales: newSales });
  };

  // add this alongside your other handlers
  const handleNewProductVendorChange = (ids) => {
    setNewProductData((prev) => ({ ...prev, vendor: ids }));
  };

  // Updated handleProductChange so that unit price is automatically set
  const handleProductChange = (index, value) => {
    if (value === "new") {
      setShowNewProductDialog(true);
    } else {
      // Find the matching product to fill in the selling price
      const matchingProduct = products.find(
        (product) => product.id.toString() === value,
      );
      const newSales = [...formData.sales];
      const currentSale = newSales[index];

      // If this sale line was previously empty and customer is eligible for discount, apply it
      const shouldApplyDiscount =
        !currentSale.product && customerEligibleForDiscount;

      // Set discount with priority: masterDiscount -> customerEligible 5% -> keep existing
      const next = {
        ...newSales[index],
        product: value,
        unit_price: matchingProduct ? matchingProduct.selling_price : "",
      };
      if (masterDiscount !== "") {
        next.discount_type = "percent";
        next.discount_value = masterDiscount;
      } else if (shouldApplyDiscount) {
        next.discount_type = "percent";
        next.discount_value = "5";
      }
      newSales[index] = next;
      recalcLine(newSales[index]);
      setFormData({ ...formData, sales: newSales });
    }
    const newOpenProduct = [...openProduct];
    newOpenProduct[index] = false;
    setOpenProduct(newOpenProduct);
  };

  const handleNewProductChange = (e) => {
    const { name, value } = e.target;
    setNewProductData({ ...newProductData, [name]: value });
  };

  const handleNewProductBrandChange = (value) => {
    if (value === "new") {
      setShowNewBrandDialog(true);
    } else {
      setNewProductData({ ...newProductData, brand: value });
    }
  };

  const handleNewBrandChange = (e) => {
    setNewBrandName(e.target.value);
  };

  const handleAddSale = (e) => {
    e.preventDefault();
    e.stopPropagation();
    const newSaleItem = {
      product: "",
      unit_price: "",
      quantity: "",
      discount_type: "percent",
      discount_value:
        masterDiscount !== ""
          ? masterDiscount
          : customerEligibleForDiscount
            ? "5"
            : "",
      line_subtotal: "",
      total_price: "",
    };

    setFormData({
      ...formData,
      sales: [...formData.sales, newSaleItem],
    });
    setOpenProduct([...openProduct, false]);
  };

  // Apply the current masterDiscount percent to all lines
  const applyMasterDiscountToAll = () => {
    const pct = Math.min(Math.max(parseFloat(masterDiscount) || 0, 0), 100);
    const updated = formData.sales.map((line) => ({
      ...line,
      discount_type: "percent",
      discount_value: pct === 0 ? "" : String(pct),
    }));
    // Recalc each line totals
    updated.forEach(recalcLine);
    setFormData((prev) => ({ ...prev, sales: updated }));
  };

  // Clear the master discount and remove the discount from all lines
  const unapplyDiscountFromAll = () => {
    setMasterDiscount("");
    const updated = formData.sales.map((line) => ({
      ...line,
      discount_type: "percent",
      discount_value: "",
    }));
    updated.forEach(recalcLine);
    setFormData((prev) => ({ ...prev, sales: updated }));
  };

  const handleRemoveSale = (index) => {
    const newSales = formData.sales.filter((_, i) => i !== index);
    setFormData({ ...formData, sales: newSales });
    const newOpenProduct = openProduct.filter((_, i) => i !== index);
    setOpenProduct(newOpenProduct);
  };

  const handleCheck = useCallback(async (phone_number, options = {}) => {
    const { suppressNewCustomerDialog = false } = options;
    const cleanedPhone = String(phone_number || "").trim();
    if (!cleanedPhone) {
      setCustomerCheckMessage("Enter customer phone number first.");
      return;
    }

    setCheckingCustomer(true);
    setCustomerCheckMessage("");
    try {
      const res = await api.get(
        "alltransaction/customer/" + cleanedPhone + "/",
      );
      const customerPoints = parseFloat(res.data.loyalty_points) || 0;
      const canUseLoyaltyNow =
        !isExchange &&
        loyaltyTargetAmount > 0 &&
        loyaltyTargetAmount <= customerPoints;
      setFormData((prev) => ({ ...prev, phone_number: cleanedPhone }));
      setCustomerTotal(res.data.total_spent);
      setCustomerName(res.data.name);
      setCustomerLoyaltyPoints(customerPoints);
      setUseLoyaltyPoints(canUseLoyaltyNow);
      setFormData((prev) => ({
        ...prev,
        method: canUseLoyaltyNow ? "loyalty" : prev.method === "loyalty" ? "cash" : prev.method,
        amount_paid: canUseLoyaltyNow ? 0 : prev.amount_paid,
        amount_received: canUseLoyaltyNow ? "" : prev.amount_received,
        cash_amount: canUseLoyaltyNow ? 0 : prev.cash_amount,
        card_amount: canUseLoyaltyNow ? 0 : prev.card_amount,
        online_amount: canUseLoyaltyNow ? 0 : prev.online_amount,
        fonepay_amount: canUseLoyaltyNow ? 0 : prev.fonepay_amount,
      }));
      setCustomerCheckMessage(
        canUseLoyaltyNow ? "Customer found. Loyalty applied." : "Customer found.",
      );

      // Apply 5% discount to all sales if customer total > 0
      const customerAmount = parseFloat(res.data.total_spent) || 0;
      const isEligibleForDiscount = customerAmount > 0;
      setCustomerEligibleForDiscount(isEligibleForDiscount);

      if (isEligibleForDiscount && masterDiscount === "") {
        setFormData((prev) => ({
          ...prev,
          sales: prev.sales.map((sale) => {
            if (sale.product && sale.quantity && sale.unit_price) {
              return { ...sale, discount_type: "percent", discount_value: "5" };
            }
            return sale;
          }),
        }));
      }
    } catch (error) {
      if (error.response && error.response.status === 404) {
        // Customer not found, show dialog to create new customer
        setCustomerEligibleForDiscount(false);
        setCustomerLoyaltyPoints(0);
        setUseLoyaltyPoints(false);
        setFormData((prev) => ({
          ...prev,
          method: prev.method === "loyalty" ? "cash" : prev.method,
        }));
        setCustomerName("");
        setCustomerTotal(0);
        setCustomerCheckMessage(
          suppressNewCustomerDialog
            ? "Customer not found. No discount applied."
            : "Customer not found. Create a new customer.",
        );
        setNewCustomerData({
          customer_name: "",
          phone_number: cleanedPhone,
        });
        if (!suppressNewCustomerDialog) {
          setShowNewCustomerDialog(true);
        }
      } else {
        setError("Failed to fetch data");
        setCustomerCheckMessage("Failed to check customer.");
        setCustomerEligibleForDiscount(false);
      }
    } finally {
      setCheckingCustomer(false);
    }
  }, [api, isExchange, loyaltyTargetAmount, masterDiscount]);

  // When arriving from a return, reuse the original customer's phone number and
  // run the customer check once so any discount is applied automatically.
  useEffect(() => {
    if (!isExchange || exchangePhoneCheckedRef.current) return;
    const carriedPhone = String(exchangeContext?.phone_number || "").trim();
    if (!carriedPhone) return;

    exchangePhoneCheckedRef.current = true;
    handleCheck(carriedPhone, { suppressNewCustomerDialog: true });
  }, [isExchange, exchangeContext.phone_number, handleCheck]);

  const handleCreateCustomer = async () => {
    try {
      const res = await api.post("alltransaction/customer/", newCustomerData);
      setCustomerTotal(res.data.total_spent);
      setCustomerName(res.data.name);
      setCustomerLoyaltyPoints(parseFloat(res.data.loyalty_points) || 0);
      setUseLoyaltyPoints(false);
      setCustomerCheckMessage("Customer created successfully.");
      setCustomerEligibleForDiscount(false);
      setShowNewCustomerDialog(false);
      setNewCustomerData({ customer_name: "", phone_number: "" });
    } catch (error) {
      setError("Failed to create customer");
    }
  };

  const handleSubmit = async (e) => {
    e?.preventDefault();
    try {
      setSubLoading(true);
      // Validate amount paid (empty only) for non-mixed
      if (
        !useLoyaltyPoints &&
        formData.method !== "mixed" &&
        requiresPaymentInput &&
        (formData.amount_paid === null || formData.amount_paid === "")
      ) {
        setPaymentToast("Please enter the amount paid before submitting.");
        setSubLoading(false);
        return;
      }
      // Prepare lines (ensure discount amount computed)
      const preparedSales = formData.sales.map((line) => {
        const clone = { ...line };
        recalcLine(clone);
        const qty = parseFloat(clone.quantity) || 0;
        const price = parseFloat(clone.unit_price) || 0;
        const lineSubtotal = qty * price;

        let discountAmt = 0;
        if (clone.discount_type === "percent") {
          const percent = Math.min(
            Math.max(parseFloat(clone.discount_value) || 0, 0),
            100,
          );
          discountAmt = (lineSubtotal * percent) / 100;
        } else if (clone.discount_type === "amount") {
          discountAmt = Math.min(
            Math.max(parseFloat(clone.discount_value) || 0, 0),
            lineSubtotal,
          );
        }

        const net = lineSubtotal - discountAmt;
        return {
          product: clone.product,
          unit_price: price,
          quantity: qty,
          discount: discountAmt, // backend expects amount
          total_price: net,
        };
      });
      // console.debug("formdata before submit:", formData);
      const originalTotal = totalAmount;
      const deliveryChargeValue = parseFloat(formData.delivery_charge) || 0;
      const mixedAmount =
        (parseFloat(formData.cash_amount) || 0) +
        (parseFloat(formData.card_amount) || 0) +
        (parseFloat(formData.online_amount) || 0) +
        (parseFloat(formData.fonepay_amount) || 0);
      const prepaidTotal = (() => {
        const enteredAmountPaid = parseFloat(
          formData.amountPaid ?? formData.amount_paid,
        );
        if (Number.isFinite(enteredAmountPaid) && enteredAmountPaid > 0) {
          return enteredAmountPaid;
        }

        return (parseFloat(totalAmount) || 0) + deliveryChargeValue;
      })();
      const exchangeRawPaid =
        formData.method === "mixed"
          ? mixedAmount
          : parseFloat(formData.amount_paid) || 0;
      // Raw amount paid (no clamping); mixed sums its parts
      const rawPaid = isExchange
        ? exchangeExceededAmount > 0
          ? exchangeRawPaid
          : 0
        : formData.method === "mixed"
          ? mixedAmount
          : parseFloat(formData.amount_paid) || 0;

      let payload = {
        ...formData,
        sales: preparedSales,
        subtotal: subtotal,
        total_amount: originalTotal,
        use_loyalty_points: useLoyaltyPoints,
        loyalty_points_used: useLoyaltyPoints ? originalTotal : 0,
        is_ncm: Boolean(formData.is_ncm),
        delivery_charge: formData.is_ncm
          ? parseFloat(formData.delivery_charge) || 0
          : 0,
        cod_amount: formData.is_ncm ? parseFloat(formData.cod_amount) || 0 : 0,
        cash_amount: parseFloat(formData.cash_amount) || 0,
        card_amount: parseFloat(formData.card_amount) || 0,
        online_amount: parseFloat(formData.online_amount) || 0,
        fonepay_amount: parseFloat(formData.fonepay_amount) || 0,
        amount_paid: rawPaid,
        credited_amount: formData.credited_amount || 0,
        is_sale_exchange: isExchange,
        exchange_previous_balance: isExchange ? previousBalance : 0,
        exchange_exceeded_amount: isExchange ? exchangeExceededAmount : 0,
        exchange_desc:
          isExchange && exchangeExceededAmount > 0
            ? `Sales exchanged exceeding balance ${previousBalance.toFixed(2)}`
            : "",
      };

      if (useLoyaltyPoints) {
        payload.amount_paid = 0;
        payload.cash_amount = 0;
        payload.card_amount = 0;
        payload.online_amount = 0;
        payload.fonepay_amount = 0;
        payload.credited_amount = 0;
        payload.method = "loyalty";
      }

      if (isExchange) {
        payload.cash_amount = 0;
        payload.online_amount = 0;
        payload.card_amount = 0;
        payload.fonepay_amount = 0;

        if (exchangeExceededAmount <= 0) {
          payload.amount_paid = 0;
          payload.credited_amount = 0;
          payload.method = "cash";
        } else if (formData.method === "mixed") {
          payload.amount_paid = mixedAmount;
          payload.cash_amount = parseFloat(formData.cash_amount) || 0;
          payload.card_amount = parseFloat(formData.card_amount) || 0;
          payload.online_amount = parseFloat(formData.online_amount) || 0;
          payload.fonepay_amount = parseFloat(formData.fonepay_amount) || 0;
        } else if (formData.method === "cash") {
          payload.cash_amount = payload.amount_paid;
        } else if (formData.method === "online") {
          payload.online_amount = payload.amount_paid;
        } else if (formData.method === "card") {
          payload.card_amount = payload.amount_paid;
        } else if (formData.method === "fonepay") {
          payload.fonepay_amount = payload.amount_paid;
        } else if (formData.method === "credit") {
          payload.credited_amount = Math.max(
            0,
            exchangeExceededAmount - (parseFloat(formData.amount_paid) || 0),
          );
        }
      } else if (formData.is_ncm && formData.prepaid) {
        const prepaidMethod =
          formData.prepaid_target === "credit"
            ? "credit"
            : formData.prepaid_target;
        payload.method = prepaidMethod;
        payload.cash_amount = 0;
        payload.online_amount = 0;
        payload.card_amount = 0;
        payload.fonepay_amount = 0;
        payload.credited_amount = 0;
        payload.writeoff = 0;

        if (formData.prepaid_target === "cash")
          payload.cash_amount = prepaidTotal;
        else if (formData.prepaid_target === "online")
          payload.online_amount = prepaidTotal;
        else if (formData.prepaid_target === "card")
          payload.card_amount = prepaidTotal;
        else if (formData.prepaid_target === "fonepay")
          payload.fonepay_amount = prepaidTotal;
        else if (formData.prepaid_target === "credit")
          payload.credited_amount = prepaidTotal;
      } else if (formData.is_ncm && !formData.prepaid) {
        payload.amount_paid = 0;
      } else if (formData.method == "cash") {
        payload.cash_amount = payload.amount_paid;
      } else if (formData.method == "online") {
        payload.online_amount = payload.amount_paid;
      } else if (formData.method == "card") {
        payload.card_amount = payload.amount_paid;
      } else if (formData.method == "fonepay") {
        payload.fonepay_amount = payload.amount_paid;
      }
      console.log("Prepared payload for submission:", payload);

      console.log("Submitting payload:", payload);
      const response = isEdit
        ? await api.patch(
            `alltransaction/salestransaction/${salesId}/`,
            payload,
          )
        : await api.post("alltransaction/salestransaction/", payload);
      // navigate('/invoice/' + response.data.id);
      navigate("/sales/branch/" + branchId);
    } catch (error) {
      // Optionally set error UI
    } finally {
      setSubLoading(false);
    }
  };

  const handleAddProduct = async (e) => {
    e.preventDefault();
    try {
      const response = await api.post("allinventory/product/", newProductData);
      setProducts([...products, response.data]);
      setNewProductData({
        name: "",
        brand: "",
        selling_price: "",
        cost_price: "",
        branch: branchId,
      });
      setShowNewProductDialog(false);
    } catch (error) {
      // Optionally set error UI
    }
  };

  const handleAddBrand = async (e) => {
    e.preventDefault();
    try {
      const response = await api.post("allinventory/brand/", {
        name: newBrandName,
        branch: branchId, // Assuming brand belongs to the same branch
      });
      setBrands([...brands, response.data]);
      setNewBrandName("");
      setShowNewBrandDialog(false);
      setNewProductData({
        ...newProductData,
        brand: response.data.id.toString(),
      });
    } catch (error) {
      // Optionally set error UI
    }
  };

  // removed unused calculateTotalPrice helper

  // Recalculate a single line based on discount type and value
  const recalcLine = (line) => {
    const qty = parseFloat(line.quantity) || 0;
    const price = parseFloat(line.unit_price) || 0;
    const lineSubtotal = qty * price;
    let discountAmt = 0;

    if (line.discount_type === "percent") {
      let percent = parseFloat(line.discount_value) || 0;
      if (percent < 0) percent = 0;
      if (percent > 100) percent = 100;
      discountAmt = (lineSubtotal * percent) / 100;
    } else if (line.discount_type === "amount") {
      let amount = parseFloat(line.discount_value) || 0;
      if (amount < 0) amount = 0;
      if (amount > lineSubtotal) amount = lineSubtotal;
      discountAmt = amount;
    }

    line.line_subtotal = lineSubtotal ? lineSubtotal.toFixed(2) : "";
    line.total_price = lineSubtotal
      ? (lineSubtotal - discountAmt).toFixed(2)
      : "";
  };

  // Keydown handling for product scanning
  const [currentWord, setCurrentWord] = useState("");
  const handleKeyDown = (e) => {
    // Ignore modified keys and repeated keydown events
    if (e.altKey || e.ctrlKey || e.metaKey) return;

    // Don't intercept typing inside inputs/textareas/selects or contenteditable
    const target = e.target;
    const tag = target?.tagName?.toLowerCase();
    const role = target?.getAttribute?.("role");
    const isAriaCombo =
      role === "combobox" || role === "listbox" || role === "option";
    const hasPopup =
      target?.getAttribute?.("aria-haspopup") === "listbox" ||
      target?.getAttribute?.("aria-haspopup") === "dialog";
    const isEditable =
      target?.isContentEditable ||
      tag === "input" ||
      tag === "textarea" ||
      tag === "select";
    const isInteractive = isEditable || isAriaCombo || hasPopup;

    if (e.key === "Enter") {
      // Prevent immediate re-trigger from key repeat (which caused instant close/submit)
      if (e.repeat) {
        e.preventDefault();
        return;
      }
      // If payment dialog open and focus is inside an interactive element, let native form submit handle or selection proceed
      if (showPaymentDialog && isInteractive) {
        return; // allow form submission by browser
      }
      // If payment dialog open but not focused on interactive element, trigger submit
      if (showPaymentDialog && !isInteractive) {
        e.preventDefault();
        handleSubmit();
        return;
      }
      // If focus is currently on an interactive element in main form (e.g., product combobox, method select trigger), do not open payment dialog; allow its default behavior.
      if (!showPaymentDialog && isInteractive) {
        return;
      }
      // If no current barcode word, open payment dialog instead of submitting directly
      if (currentWord.trim().length === 0) {
        e.preventDefault();
        if (useLoyaltyPoints) {
          handleSubmit(e);
        } else {
          setShowPaymentDialog(true);
        }
        return;
      }
      const scannedCode = currentWord.slice(-13, -1);

      const matchingProduct = products.find(
        (product) => product.uid === scannedCode,
      );

      if (matchingProduct) {
        const productIdStr = matchingProduct.id.toString();

        // First, check if a sale already exists for this product
        const existingSaleIndex = formData.sales.findIndex(
          (sale) => sale.product === productIdStr,
        );

        if (existingSaleIndex !== -1) {
          // Increase quantity for the existing sale
          const updatedSales = [...formData.sales];
          const existingSale = updatedSales[existingSaleIndex];
          const currentQuantity = parseInt(existingSale.quantity, 10) || 0;
          const newQuantity = currentQuantity + 1;
          existingSale.quantity = newQuantity;
          recalcLine(existingSale);
          setFormData((prevFormData) => ({
            ...prevFormData,
            sales: updatedSales,
          }));
        } else {
          // No existing sale for this product; check for an empty sale entry first
          const emptySaleIndex = formData.sales.findIndex(
            (sale) => !sale.product,
          );
          if (emptySaleIndex !== -1) {
            const updatedSales = [...formData.sales];
            updatedSales[emptySaleIndex] = {
              product: productIdStr,
              unit_price: matchingProduct.selling_price,
              quantity: 1,
              discount_type: "percent",
              discount_value:
                masterDiscount !== ""
                  ? masterDiscount
                  : customerEligibleForDiscount
                    ? "5"
                    : "",
              line_subtotal: matchingProduct.selling_price,
              total_price: matchingProduct.selling_price,
            };
            recalcLine(updatedSales[emptySaleIndex]);
            setFormData((prevFormData) => ({
              ...prevFormData,
              sales: updatedSales,
            }));
          } else {
            // Neither an existing sale nor an empty sale found, so add a new sale entry
            const newSale = {
              product: productIdStr,
              unit_price: matchingProduct.selling_price,
              quantity: 1,
              discount_type: "percent",
              discount_value:
                masterDiscount !== ""
                  ? masterDiscount
                  : customerEligibleForDiscount
                    ? "5"
                    : "",
              line_subtotal: matchingProduct.selling_price,
              total_price: matchingProduct.selling_price,
            };
            recalcLine(newSale);
            setFormData((prevFormData) => ({
              ...prevFormData,
              sales: [...prevFormData.sales, newSale],
            }));
          }
        }
      }
      setCurrentWord("");
    } else {
      // Accumulate barcode-like input only when not typing into inputs
      if (!isEditable) {
        setCurrentWord((prev) => prev + e.key);
      }
    }
  };

  useEffect(() => {
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [currentWord, products, showPaymentDialog]);

  // ESC to close payment dialog
  useEffect(() => {
    const escHandler = (e) => {
      if (e.key === "Escape" && showPaymentDialog) {
        setShowPaymentDialog(false);
      }
    };
    window.addEventListener("keydown", escHandler);
    return () => window.removeEventListener("keydown", escHandler);
  }, [showPaymentDialog]);

  // Recompute summary when sales change
  useEffect(() => {
    let newSubtotal = 0;
    let newTotalDiscount = 0;
    formData.sales.forEach((s) => {
      const qty = parseFloat(s.quantity) || 0;
      const price = parseFloat(s.unit_price) || 0;
      const lineSub = qty * price;
      newSubtotal += lineSub;

      if (s.discount_type === "percent") {
        const percent = Math.min(
          Math.max(parseFloat(s.discount_value) || 0, 0),
          100,
        );
        newTotalDiscount += (lineSub * percent) / 100;
      } else if (s.discount_type === "amount") {
        const amount = Math.min(
          Math.max(parseFloat(s.discount_value) || 0, 0),
          lineSub,
        );
        newTotalDiscount += amount;
      }
    });
    setSubtotal(newSubtotal);
    setTotalDiscount(newTotalDiscount);
    setTotalAmount(newSubtotal - newTotalDiscount);
    // Auto-fill amount_paid with payable when not in credit/mixed mode
    // setFormData((prev) => ({
    //   ...prev,
    //   amount_paid: (prev.method === "credit" || prev.method === "mixed") ? prev.amount_paid : Math.max(0, (newSubtotal - newTotalDiscount) - (Math.min(Math.max(parseFloat(prev.writeoff) || 0, 0), (newSubtotal - newTotalDiscount))))
    // }));
  }, [formData.sales]);

  // (Removed previous effect that overwrote user-entered amount_paid.)

  // Mixed payment: payable is sum of parts; derive writeoff = totalAmount - sum
  useEffect(() => {
    if (formData.method !== "mixed") return;
    const cash = parseFloat(formData.cash_amount) || 0;
    const card = parseFloat(formData.card_amount) || 0;
    const online = parseFloat(formData.online_amount) || 0;
    const fonepay = parseFloat(formData.fonepay_amount) || 0;
    const sum = cash + card + online + fonepay; // raw sum
    setPayable(paymentTargetAmount);
    setFormData((prev) => ({
      ...prev,
      writeoff: Math.max(0, paymentTargetAmount - sum),
      amount_paid: sum,
    }));
  }, [
    formData.cash_amount,
    formData.card_amount,
    formData.online_amount,
    formData.fonepay_amount,
    formData.method,
    paymentTargetAmount,
  ]);

  // No separate global discount; totalAmount derived above

  return (
    <div className="flex min-h-screen bg-gradient-to-br from-slate-900 to-slate-800">
      <Sidebar className="hidden lg:block w-64 flex-shrink-0" />
      <div className="flex-grow lg:ml-64 overflow-auto">
        <div className="">
          <div className="bg-slate-800 p-6 rounded-lg shadow-lg">

<p className="text-white text-3xl text-center p-6 font-bold">Aama Ko Nana</p>
            <div className="flex justify-between items-center mb-4">
              <h2 className="text-2xl lg:text-3xl font-bold mb-6 text-white">
                {isExchange ? "Sale Exchange" : "Add Sales Transaction"}
              </h2>
              <Button
                type="button"
                variant="outline"
                className="px-3 py-2 text-white border-slate-600 bg-slate-700 hover:bg-slate-600"
                onClick={() => setShowSettingsDialog(true)}
                title="Transaction Settings"
              >
                <Menu className="h-5 w-5" />
              </Button>
            </div>

            {error && <p className="text-red-600 mb-4">{error}</p>}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                setShowPaymentDialog(true);
              }}
              className="space-y-6"
            >
              <div className="grid grid-cols-1 md:grid-cols-12 gap-10">
                <div className="flex flex-col col-span-3">
                  <Label
                    htmlFor="date"
                    className="text-sm font-medium text-white mb-2"
                  >
                    Date
                  </Label>
                  <Input
                    type="date"
                    id="date"
                    name="date"
                    value={formData.date}
                    onChange={(e) =>
                      setFormData({ ...formData, date: e.target.value })
                    }
                    className="bg-slate-700 border-slate-600 text-white focus:ring-purple-500 focus:border-purple-500"
                    required
                  />
                </div>
                <div className="flex flex-col col-span-9">
                  <Label
                    htmlFor="bill_no"
                    className="text-sm font-medium text-white mb-2"
                  >
                    Bill No.
                  </Label>
                  <Input
                    type="text"
                    id="bill_no"
                    name="bill_no"
                    placeholder="Enter bill number"
                    value={formData.bill_no}
                    onChange={(e) =>
                      setFormData({ ...formData, bill_no: e.target.value })
                    }
                    className="bg-slate-700 border-slate-600 text-white focus:ring-purple-500 focus:border-purple-500"
                    required
                  />
                </div>
              </div>

              <div className="flex flex-col">
                <Label
                  htmlFor="remark"
                  className="text-sm font-medium text-lime-300 mb-2"
                >
                  Remark
                </Label>
                <Input
                  type="text"
                  id="remark"
                  name="remark"
                  placeholder="Enter remark for this sale"
                  value={formData.remark}
                  onChange={(e) =>
                    setFormData({ ...formData, remark: e.target.value })
                  }
                  className="bg-slate-700 border-slate-600 text-lime-200 placeholder:text-lime-200/40 focus:ring-lime-500 focus:border-lime-500"
                />
              </div>

              {/* Branch Select – added exactly like in your purchase form */}
              {/* <div className="flex flex-col">
                <Label htmlFor="branch" className="text-sm font-medium text-white mb-2">
                  Branch
                </Label>
                <Select
                  onValueChange={(value) => setFormData({ ...formData, branch: value })}
                  value={formData.branch}
                >
                  <SelectTrigger className="w-full bg-slate-700 border-slate-600 text-white">
                    <SelectValue placeholder="Select branch" />
                  </SelectTrigger>
                  <SelectContent className="bg-slate-800 border-slate-700">
                    {userBranch && Object.keys(userBranch).length > 0 ? (
                      <SelectItem value={userBranch.id.toString()} className="text-white">
                        {userBranch.name}
                      </SelectItem>
                    ) : (
                      <SelectItem value={branch.id?.toString()} className="text-white">
                        {branch.name}
                      </SelectItem>
                    )}
                  </SelectContent>
                </Select>
              </div> */}

              {/* Bill-like items table */}
              <div className="bg-slate-700 rounded shadow p-4">
                <Table className="text-white">
                  <TableHeader>
                    <TableRow className="border-slate-600">
                      <TableHead className="text-slate-300">#</TableHead>
                      <TableHead className="text-slate-300">Product</TableHead>
                      <TableHead className="text-slate-300 ">
                        Unit Price
                      </TableHead>
                      <TableHead className="text-slate-300 ">Qty</TableHead>
                      <TableHead className="text-slate-300 ">
                        Subtotal
                      </TableHead>
                      <TableHead className="text-slate-300">Discount</TableHead>
                      <TableHead className="text-slate-300 ">Net</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {formData.sales.map((sale, index) => (
                      <TableRow key={index} className="border-slate-600">
                        <TableCell className="w-12 text-slate-200">
                          {index + 1}
                        </TableCell>
                        <TableCell className="w-[360px]">
                          <div className="flex items-center gap-2">
                            <div className="flex-1">
                              <Popover
                                open={openProduct[index]}
                                onOpenChange={(open) => {
                                  const newOpenProduct = [...openProduct];
                                  newOpenProduct[index] = open;
                                  setOpenProduct(newOpenProduct);
                                }}
                              >
                                <PopoverTrigger asChild>
                                  <Button
                                    variant="outline"
                                    role="combobox"
                                    aria-expanded={openProduct[index]}
                                    className="w-full justify-between bg-slate-600 border-slate-500 text-white hover:bg-slate-500"
                                  >
                                    {sale.product
                                      ? products.find(
                                          (p) =>
                                            p.id.toString() === sale.product,
                                        )?.name
                                      : "Select a product..."}
                                    <ChevronsUpDown className="ml-2 h-4 w-4 shrink-0 opacity-50" />
                                  </Button>
                                </PopoverTrigger>
                                <PopoverContent className="w-[320px] p-0 bg-slate-700 border-slate-600">
                                  <Command className="bg-slate-700 border-slate-600">
                                    <CommandInput
                                      placeholder="Search product..."
                                      className="bg-slate-700 text-white"
                                    />
                                    <CommandList>
                                      <CommandEmpty>
                                        No product found.
                                      </CommandEmpty>
                                      <CommandGroup>
                                        {products.map((product) => (
                                          <CommandItem
                                            key={product.id}
                                            onSelect={() =>
                                              handleProductChange(
                                                index,
                                                product.id.toString(),
                                              )
                                            }
                                            className="text-white hover:bg-slate-600"
                                          >
                                            <Check
                                              className={cn(
                                                "mr-2 h-4 w-4",
                                                sale.product ===
                                                  product.id.toString()
                                                  ? "opacity-100"
                                                  : "opacity-0",
                                              )}
                                            />
                                            {product.name}
                                          </CommandItem>
                                        ))}
                                        <CommandItem
                                          onSelect={() =>
                                            handleProductChange(index, "new")
                                          }
                                          className="text-white hover:bg-slate-600"
                                        >
                                          <PlusCircle className="mr-2 h-4 w-4" />{" "}
                                          Add a new product
                                        </CommandItem>
                                      </CommandGroup>
                                    </CommandList>
                                  </Command>
                                </PopoverContent>
                              </Popover>
                            </div>
                            {formData.sales.length > 1 && (
                              <Button
                                type="button"
                                size="icon"
                                variant="ghost"
                                className="text-red-400 hover:text-red-300 hover:bg-transparent"
                                title="Remove line"
                                onClick={() => handleRemoveSale(index)}
                              >
                                <Trash2 className="h-4 w-4" />
                              </Button>
                            )}
                          </div>
                        </TableCell>
                        <TableCell className="w-[140px] ">
                          <Input
                            type="number"
                            name="unit_price"
                            value={sale.unit_price}
                            onChange={(e) => handleChange(index, e)}
                            className="bg-slate-600 border-slate-500 text-white  font-mono tabular-nums"
                            placeholder="0.00"
                            required
                          />
                        </TableCell>
                        <TableCell className="w-[120px] ">
                          <Input
                            type="number"
                            name="quantity"
                            value={sale.quantity}
                            onChange={(e) => handleChange(index, e)}
                            className="bg-slate-600 border-slate-500 text-white  font-mono tabular-nums"
                            placeholder="0"
                            required
                          />
                        </TableCell>
                        <TableCell className="w-[140px] ">
                          <Input
                            type="number"
                            value={sale.line_subtotal}
                            readOnly
                            className="bg-slate-600 border-slate-500 text-white  font-mono tabular-nums"
                          />
                        </TableCell>
                        <TableCell className="w-[220px]">
                          <div className="flex">
                            <Select
                              value={sale.discount_type}
                              onValueChange={(value) =>
                                handleDiscountTypeChange(index, value)
                              }
                            >
                              <SelectTrigger className="w-16 bg-slate-600 border-slate-500 rounded-none rounded-l text-white">
                                <SelectValue />
                              </SelectTrigger>
                              <SelectContent className="bg-slate-800 border-slate-700">
                                <SelectItem
                                  value="percent"
                                  className="text-white"
                                >
                                  %
                                </SelectItem>
                                <SelectItem
                                  value="amount"
                                  className="text-white"
                                >
                                  Amount
                                </SelectItem>
                              </SelectContent>
                            </Select>
                            <Input
                              type="number"
                              name="discount_value"
                              value={sale.discount_value}
                              onChange={(e) => handleChange(index, e)}
                              className="bg-slate-600 rounded-none rounded-r border-slate-500 text-white flex-1  font-mono tabular-nums"
                              placeholder={
                                sale.discount_type === "percent" ? "%" : "0.00"
                              }
                            />
                          </div>
                        </TableCell>
                        <TableCell className="w-[140px] text-right">
                          <Input
                            type="number"
                            value={sale.total_price}
                            readOnly
                            className="bg-slate-600 border-slate-500 text-white  font-mono tabular-nums"
                          />
                        </TableCell>
                      </TableRow>
                    ))}
                    {/* <Button type="button" className=" p-0"> */}
                    <PlusCircle
                      onClick={(e) => handleAddSale(e)}
                      className="w-6 h-6 hover:text-green-500 mt-2 text-white font-bold"
                    />
                    {/* </Button> */}
                  </TableBody>
                  <TableFooter>
                    <TableRow className="border-t border-slate-600">
                      <TableCell colSpan={4}></TableCell>
                      <TableCell className="text-right text-base font-bold text-cyan-300">
                        {subtotal.toFixed(2)}
                      </TableCell>
                      <TableCell className="text-right text-base font-bold text-yellow-300">
                        {totalDiscount.toFixed(2)}
                      </TableCell>
                      <TableCell className="text-right text-lg font-extrabold text-green-300">
                        {totalAmount.toFixed(2)}
                      </TableCell>
                    </TableRow>
                  </TableFooter>
                </Table>
              </div>

              {/* Table footer already shows totals; removed extra summary card for a more bill-like feel */}

              {isExchange && (
                <div className="mt-3 grid grid-cols-2 gap-3">
                  <div className="rounded-lg border border-slate-700 bg-slate-800 px-4 py-3">
                    <div className="text-xs font-medium text-slate-400">
                      Available Balance
                    </div>
                    <div className="mt-1 font-mono text-2xl font-bold text-cyan-300">
                      {previousBalance.toFixed(2)}
                    </div>
                  </div>
                  <div className="rounded-lg border border-slate-700 bg-slate-800 px-4 py-3">
                    <div className="text-xs font-medium text-slate-400">
                      {exchangeExceededAmount > 0
                        ? "Extra Payment Required"
                        : "Remaining Balance"}
                    </div>
                    <div
                      className={cn(
                        "mt-1 font-mono text-2xl font-bold",
                        exchangeExceededAmount > 0
                          ? "text-amber-300"
                          : "text-green-300",
                      )}
                    >
                      {(exchangeExceededAmount > 0
                        ? exchangeExceededAmount
                        : exchangeRemainingBalance
                      ).toFixed(2)}
                    </div>
                  </div>
                </div>
              )}

              <Button
                type="submit"
                disabled={subLoading}
                className="w-full bg-green-600 hover:bg-green-700 text-white"
              >
                Proceed to Payment (Enter)
              </Button>
            </form>

            <NewProductDialog
              open={showNewProductDialog}
              setOpen={setShowNewProductDialog}
              newProductData={newProductData}
              handleNewProductChange={handleNewProductChange}
              handleNewProductBrandChange={handleNewProductBrandChange}
              handleNewProductVendorChange={handleNewProductVendorChange}
              handleAddProduct={handleAddProduct}
              brands={brands}
              openBrand={openBrand} // You can manage openBrand state within the dialog if needed
              setOpenBrand={setOpenBrand}
              branches={branch}
              userBranch={userBranch}
              selectedBranch={branchId}
              vendors={vendors} // Pass vendors to the dialog
            />

            <Dialog
              open={showNewDebtorDialog}
              onOpenChange={setShowNewDebtorDialog}
            >
              <DialogContent className="sm:max-w-[425px] bg-slate-800 text-white">
                <DialogHeader>
                  <DialogTitle>Add New Debtor</DialogTitle>
                  <DialogDescription>
                    Fill in the debtor's details below.
                  </DialogDescription>
                </DialogHeader>
                <div className="grid gap-4 py-4">
                  <div className="grid grid-cols-4 items-center gap-4">
                    <Label htmlFor="debtor_name" className="text-right">
                      Name
                    </Label>
                    <Input
                      id="debtor_name"
                      value={newDebtorData.name}
                      onChange={(e) =>
                        setNewDebtorData({
                          ...newDebtorData,
                          name: e.target.value,
                        })
                      }
                      className="col-span-3 bg-slate-700 border-slate-600 text-white"
                    />
                  </div>
                  <div className="grid grid-cols-4 items-center gap-4">
                    <Label htmlFor="debtor_phone" className="text-right">
                      Phone Number
                    </Label>
                    <Input
                      id="debtor_phone"
                      value={newDebtorData.phone_number}
                      onChange={(e) =>
                        setNewDebtorData({
                          ...newDebtorData,
                          phone_number: e.target.value,
                        })
                      }
                      className="col-span-3 bg-slate-700 border-slate-600 text-white"
                    />
                  </div>
                  <div className="grid grid-cols-4 items-center gap-4">
                    <Label htmlFor="debtor_due" className="text-right">
                      Due
                    </Label>
                    <Input
                      id="debtor_due"
                      type="number"
                      value={newDebtorData.due}
                      onChange={(e) =>
                        setNewDebtorData({
                          ...newDebtorData,
                          due: e.target.value,
                        })
                      }
                      className="col-span-3 bg-slate-700 border-slate-600 text-white"
                    />
                  </div>
                </div>
                <DialogFooter>
                  <Button
                    type="button"
                    className="bg-green-600 hover:bg-green-700 text-white"
                    onClick={addNewDebtor}
                  >
                    Add Debtor
                  </Button>
                </DialogFooter>
              </DialogContent>
            </Dialog>

            {/* Payment Dialog (Full-screen with left/right split and mixed payments) */}
            <Dialog
              open={showPaymentDialog}
              onOpenChange={setShowPaymentDialog}
            >
              <DialogContent
                className="fixed inset-0 m-5 p-0 bg-slate-900/95 text-white flex flex-col rounded-none border-0 shadow-none translate-x-0 translate-y-0 overflow-hidden"
                style={{ width: "98vw", maxWidth: "97vw", height: "97vh" }}
              >
                {/* Header */}
                <div className="px-6 py-4 border-b border-slate-700 flex items-center justify-between">
                  <DialogTitle className="text-xl font-semibold">
                    {isExchange ? "Sale Exchange Payment" : "Payment"}:
                  </DialogTitle>
                  <DialogDescription className="text-slate-400 mt-1">
                    Bill #{formData.bill_no} • {formData.date}
                  </DialogDescription>
                </div>
                {/* Body */}
                <div className="flex flex-1 overflow-hidden">
                  {/* Left: details */}
                  <div className="w-1/2 border-r border-slate-800 flex flex-col">
                    <div className="px-6 py-3 flex items-center justify-between">
                      <h3 className="text-lg font-medium">Details</h3>
                      <span className="text-xs text-slate-400">
                        {formData.sales.length} items
                      </span>
                    </div>
                    <div className="flex-1 overflow-hidden px-6 pb-4">
                      <ScrollArea className="h-full">
                        <Table className="text-sm">
                          <TableHeader>
                            <TableRow className="border-slate-700">
                              <TableHead className="text-slate-400 w-10">
                                #
                              </TableHead>
                              <TableHead className="text-slate-400">
                                Item
                              </TableHead>
                              <TableHead className="text-slate-400 text-right w-16">
                                Qty
                              </TableHead>
                              <TableHead className="text-slate-400 text-right w-24">
                                Price
                              </TableHead>
                              <TableHead className="text-slate-400 text-right w-24">
                                Disc
                              </TableHead>
                              <TableHead className="text-slate-400 text-right w-24">
                                Net
                              </TableHead>
                            </TableRow>
                          </TableHeader>
                          <TableBody>
                            {formData.sales.map((s, i) => {
                              const prod = products.find(
                                (p) => p.id?.toString() === s.product,
                              );
                              const name = prod?.name || "Item";
                              const qty = parseFloat(s.quantity) || 0;
                              const price = parseFloat(s.unit_price) || 0;
                              const net = parseFloat(s.total_price) || 0;
                              const hasDisc =
                                (s.discount_type === "percent" &&
                                  (parseFloat(s.discount_value) || 0) > 0) ||
                                (s.discount_type === "amount" &&
                                  (parseFloat(s.discount_value) || 0) > 0);
                              const discLabel = hasDisc
                                ? s.discount_type === "percent"
                                  ? `${parseFloat(s.discount_value || 0)}%`
                                  : `${parseFloat(s.discount_value || 0).toFixed(2)}`
                                : "-";
                              return (
                                <TableRow key={i} className="border-slate-800">
                                  <TableCell className="text-slate-300">
                                    {i + 1}
                                  </TableCell>
                                  <TableCell className="text-slate-200 truncate max-w-[220px]">
                                    {name}
                                  </TableCell>
                                  <TableCell className="text-right font-mono tabular-nums">
                                    {qty}
                                  </TableCell>
                                  <TableCell className="text-right font-mono tabular-nums">
                                    {price.toFixed(2)}
                                  </TableCell>
                                  <TableCell className="text-right font-mono tabular-nums">
                                    {discLabel}
                                  </TableCell>
                                  <TableCell className="text-right font-mono tabular-nums">
                                    {net.toFixed(2)}
                                  </TableCell>
                                </TableRow>
                              );
                            })}
                          </TableBody>
                        </Table>
                      </ScrollArea>
                    </div>
                    <div className="mt-auto border-t border-slate-800 bg-slate-900 px-6 py-4 space-y-2">
                      <div className="flex justify-between text-base font-bold text-cyan-300">
                        <span>Subtotal</span>
                        <span className="font-mono text-lg font-bold">
                          {subtotal.toFixed(2)}
                        </span>
                      </div>
                      <div className="flex justify-between text-lg font-semibold text-yellow-300">
                        <span>Discount</span>
                        <span className="font-mono text-xl font-bold">
                          {totalDiscount.toFixed(2)}
                        </span>
                      </div>
                      {isExchange && (
                        <>
                          <div className="flex justify-between text-slate-300 text-sm">
                            <span>Previous Return</span>
                            <span className="font-mono">
                              {previousBalance.toFixed(2)}
                            </span>
                          </div>
                          <div className="flex justify-between text-slate-300 text-sm">
                            <span>Used From Balance</span>
                            <span className="font-mono">
                              {exchangeAppliedAmount.toFixed(2)}
                            </span>
                          </div>
                          {exchangeExceededAmount > 0 ? (
                            <div className="flex justify-between text-amber-300 text-sm">
                              <span>Extra Payment Required</span>
                              <span className="font-mono">
                                {exchangeExceededAmount.toFixed(2)}
                              </span>
                            </div>
                          ) : (
                            <div className="flex justify-between text-slate-300 text-sm">
                              <span>Remaining Balance</span>
                              <span className="font-mono">
                                {exchangeRemainingBalance.toFixed(2)}
                              </span>
                            </div>
                          )}
                        </>
                      )}
                      <div className="flex justify-between text-slate-300 text-sm">
                        <span>Write-off</span>
                        <span className="font-mono">
                          {(parseFloat(formData.writeoff) || 0).toFixed(2)}
                        </span>
                      </div>
                      <div className="flex justify-between text-xl font-bold text-green-300">
                        <span>Total</span>
                        <span className="font-mono text-2xl font-extrabold">
                          {totalAmount.toFixed(2)}
                        </span>
                      </div>
                    </div>
                  </div>
                  {/* Right: payment */}
                  <div className="w-1/2 flex flex-col">
                    <div className="px-6 py-3">
                      <h3 className="text-lg font-medium mb-4">Payment</h3>

                      <form className="space-y-4" onSubmit={handleSubmit}>
                        {isExchange && (
                          <div className="rounded-lg border border-slate-700 bg-slate-800 px-4 py-3">
                            <div className="flex items-center justify-between gap-4">
                              <div>
                                <div className="text-sm font-medium text-slate-300">
                                  {exchangeExceededAmount > 0
                                    ? "Extra Payment Required"
                                    : "Remaining Balance"}
                                </div>
                                <div className="mt-1 text-xs text-slate-400">
                                  Available {previousBalance.toFixed(2)} • Used{" "}
                                  {exchangeAppliedAmount.toFixed(2)}
                                </div>
                              </div>
                              <div
                                className={cn(
                                  "font-mono text-3xl font-bold",
                                  exchangeExceededAmount > 0
                                    ? "text-amber-300"
                                    : "text-green-300",
                                )}
                              >
                                {(exchangeExceededAmount > 0
                                  ? exchangeExceededAmount
                                  : exchangeRemainingBalance
                                ).toFixed(2)}
                              </div>
                            </div>
                          </div>
                        )}
                        <div>
                          <div className="flex justify-between mb-1">
                            Total:{" "}
                            <span className="font-mono text-lg font-bold text-green-300">
                              {totalAmount.toFixed(2)}
                            </span>
                          </div>
                          <div className="flex items-center justify-between my-3 gap-4">
                            <span>Amount Paid:</span>
                            <Input
                              type="number"
                              value={formData.amount_paid ?? ""}
                              required={
                                requiresPaymentInput &&
                                !useLoyaltyPoints &&
                                formData.method !== "loyalty"
                              }
                              disabled={useLoyaltyPoints || formData.method === "loyalty"}
                              onChange={(e) =>
                                setFormData((prev) => ({
                                  ...prev,
                                  amount_paid: e.target.value,
                                }))
                              }
                              className="bg-slate-800 border-slate-700 text-white w-32 font-mono"
                              placeholder="0.00"
                            />
                          </div>

                          {isExchange && exchangeExceededAmount <= 0 && (
                            <div className="mt-2 bg-green-600/20 border border-green-600 text-green-200 text-sm px-3 py-2 rounded">
                              Current exchange is fully covered by returned
                              balance. No additional payment is required.
                            </div>
                          )}
                          <div className="flex justify-between my-3">
                            Write-off:{" "}
                            <span className="font-mono">
                              {(parseFloat(formData.writeoff) || 0).toFixed(2)}
                            </span>
                          </div>
                          {paymentToast && (
                            <div className="mt-2 bg-yellow-600/20 border border-yellow-600 text-yellow-200 text-sm px-3 py-2 rounded flex justify-between items-center">
                              <span>{paymentToast}</span>
                              <button
                                type="button"
                                onClick={() => setPaymentToast("")}
                                className="text-xs underline"
                              >
                                dismiss
                              </button>
                            </div>
                          )}
                        </div>

                        <div className="flex items-end gap-3">
                          <div className="space-y-1 w-[300px]">
                            <Label className="text-slate-300 text-xs block">
                              Customer
                            </Label>
                            <div className="flex items-center gap-2">
                              <Input
                                type="text"
                                id="phone_number_payment"
                                name="phone_number"
                                placeholder="Phone number"
                                value={formData.phone_number}
                                onChange={(e) => {
                                  const val = e.target.value;
                                  setFormData((prev) => ({
                                    ...prev,
                                    phone_number: val,
                                  }));
                                  if (val.length === 10) {
                                    handleCheck(val);
                                  }
                                }}
                                onKeyDown={(e) => {
                                  if (e.key === "Enter") {
                                    e.preventDefault();
                                    e.stopPropagation();
                                    handleCheck(formData.phone_number);
                                  }
                                }}
                                className="bg-slate-800 border-slate-700 text-white w-48"
                              />
                              <Button
                                type="button"
                                disabled={checkingCustomer}
                                variant="outline"
                                size="sm"
                                className="bg-slate-700 border-slate-600 hover:bg-slate-600 text-slate-200 hover:text-white"
                                onClick={() => handleCheck(formData.phone_number)}
                              >
                                {checkingCustomer ? "Checking..." : "Check"}
                              </Button>
                            </div>
                            {customerName && (
                              <div className="text-xs text-blue-300">
                                {customerName}
                                {customerLoyaltyPoints > 0 && (
                                  <span className="ml-2 text-slate-300">
                                    • {parseFloat(customerLoyaltyPoints || 0).toFixed(2)} pts
                                  </span>
                                )}
                              </div>
                            )}
                          </div>
                          <div className="flex-1 space-y-1">
                            <Label className="text-slate-300 text-xs block mb-1">
                              Method
                            </Label>
                            <Select
                              value={formData.method}
                              disabled={isExchange && exchangeExceededAmount <= 0}
                              onValueChange={(value) => {
                                const loyaltySelected = value === "loyalty";
                                setUseLoyaltyPoints(loyaltySelected);
                                setFormData((prev) => ({
                                  ...prev,
                                  method: value,
                                  amount_paid: loyaltySelected ? 0 : prev.amount_paid,
                                  amount_received: loyaltySelected ? "" : prev.amount_received,
                                  cash_amount:
                                    value === "cash" ? paymentTargetAmount : value === "mixed" ? "" : 0,
                                  card_amount:
                                    value === "card" ? paymentTargetAmount : value === "mixed" ? "" : 0,
                                  online_amount:
                                    value === "online" ? paymentTargetAmount : value === "mixed" ? "" : 0,
                                  fonepay_amount:
                                    value === "fonepay" ? paymentTargetAmount : value === "mixed" ? "" : 0,
                                }));
                              }}
                            >
                              <SelectTrigger className="w-full bg-slate-800 border-slate-700 text-white">
                                <SelectValue placeholder="Select method" />
                              </SelectTrigger>
                              <SelectContent className="bg-slate-800 border-slate-700">
                                <SelectItem value="cash" className="text-white">
                                  Cash
                                </SelectItem>
                                <SelectItem value="card" className="text-white">
                                  Card
                                </SelectItem>
                                <SelectItem value="online" className="text-white">
                                  Online
                                </SelectItem>
                                <SelectItem value="fonepay" className="text-white">
                                  Fonepay
                                </SelectItem>
                                {(
                                  (originalSaleMethod === "loyalty") ||
                                  (!isExchange && !!formData.phone_number && loyaltyTargetAmount > 0 && loyaltyTargetAmount <= (parseFloat(customerLoyaltyPoints) || 0))
                                ) && (
                                  <SelectItem
                                    value="loyalty"
                                    className="text-white"
                                  >
                                    Loyalty
                                  </SelectItem>
                                )}
                                <SelectItem value="mixed" className="text-white">
                                  Mixed
                                </SelectItem>
                                <SelectItem value="credit" className="text-white">
                                  Credit
                                </SelectItem>
                              </SelectContent>
                            </Select>
                          </div>
                        </div>

                        {/* NCM Section */}
                        <div className="rounded-md border border-slate-700 bg-slate-800 p-4 space-y-4">
                          <div className="flex items-center gap-3">
                            <Checkbox
                              id="is_ncm_pay"
                              checked={!!formData.is_ncm}
                              onCheckedChange={(checked) =>
                                setFormData((prev) => ({
                                  ...prev,
                                  is_ncm: checked === true,
                                  prepaid:
                                    checked === true ? prev.prepaid : false,
                                  prepaid_target:
                                    checked === true
                                      ? prev.prepaid_target
                                      : "online",
                                  delivery_charge:
                                    checked === true
                                      ? prev.delivery_charge
                                      : "",
                                  cod_amount:
                                    checked === true ? prev.cod_amount : "",
                                }))
                              }
                            />
                            <Label
                              htmlFor="is_ncm_pay"
                              className="text-sm font-medium text-slate-200 cursor-pointer"
                            >
                              NCM Sale
                            </Label>
                          </div>

                          {formData.is_ncm && (
                            <div className="space-y-3">
                              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                                <div className="flex items-center gap-3">
                                  <Checkbox
                                    id="ncm_prepaid"
                                    checked={!!formData.prepaid}
                                    onCheckedChange={(checked) =>
                                      setFormData((prev) => ({
                                        ...prev,
                                        prepaid: checked === true,
                                      }))
                                    }
                                  />
                                  <Label
                                    htmlFor="ncm_prepaid"
                                    className="text-xs text-slate-300 cursor-pointer"
                                  >
                                    Prepaid
                                  </Label>
                                </div>
                                {formData.prepaid && (
                                  <div>
                                    <Label className="text-xs text-slate-400 mb-1 block">
                                      Add prepaid amount to
                                    </Label>
                                    <Select
                                      value={formData.prepaid_target}
                                      onValueChange={(value) =>
                                        setFormData((prev) => ({
                                          ...prev,
                                          prepaid_target: value,
                                        }))
                                      }
                                    >
                                      <SelectTrigger className="w-full bg-slate-900 border-slate-700 text-white h-9">
                                        <SelectValue placeholder="Select target" />
                                      </SelectTrigger>
                                      <SelectContent className="bg-slate-800 border-slate-700">
                                        <SelectItem
                                          value="online"
                                          className="text-white"
                                        >
                                          Online Amount
                                        </SelectItem>
                                        <SelectItem
                                          value="fonepay"
                                          className="text-white"
                                        >
                                          Fonepay Amount
                                        </SelectItem>
                                        <SelectItem
                                          value="cash"
                                          className="text-white"
                                        >
                                          Cash Amount
                                        </SelectItem>
                                        <SelectItem
                                          value="card"
                                          className="text-white"
                                        >
                                          Card Amount
                                        </SelectItem>
                                        <SelectItem
                                          value="credit"
                                          className="text-white"
                                        >
                                          Credit Amount
                                        </SelectItem>
                                      </SelectContent>
                                    </Select>
                                  </div>
                                )}
                              </div>

                              <div className="grid grid-cols-2 gap-3">
                                <div>
                                  <Label className="text-xs text-slate-400 mb-1 block">
                                    Delivery Charge
                                  </Label>
                                  <Input
                                    type="number"
                                    min="0"
                                    step="0.01"
                                    value={formData.delivery_charge}
                                    onChange={(e) =>
                                      setFormData((prev) => ({
                                        ...prev,
                                        delivery_charge: e.target.value,
                                      }))
                                    }
                                    className="bg-slate-900 border-slate-700 text-white"
                                    placeholder="0.00"
                                  />
                                </div>
                                <div>
                                  <Label className="text-xs text-slate-400 mb-1 block">
                                    COD Amount
                                  </Label>
                                  <Input
                                    type="number"
                                    min="0"
                                    step="0.01"
                                    value={formData.cod_amount}
                                    onChange={(e) =>
                                      setFormData((prev) => ({
                                        ...prev,
                                        cod_amount: e.target.value,
                                      }))
                                    }
                                    className="bg-slate-900 border-slate-700 text-white"
                                    placeholder="0.00"
                                  />
                                </div>
                              </div>
                              <div className="flex justify-between items-center border-t border-slate-700 pt-3">
                                <span className="text-xs text-slate-400">
                                  NCM Total
                                </span>
                                <span className="font-mono text-sm font-semibold text-white">
                                  {(
                                    parseFloat(formData.cod_amount) || 0
                                  ).toFixed(2) -
                                    (parseFloat(formData.delivery_charge) || 0)}
                                </span>
                              </div>
                              <div className="flex justify-between items-center border-t border-slate-700 pt-3">
                                <span className="text-xs text-slate-400">
                                  Amount Paid
                                </span>
                                <span className="font-mono text-sm font-semibold text-white">
                                  {(formData.prepaid
                                    ? (parseFloat(totalAmount) || 0) +
                                      (parseFloat(formData.delivery_charge) ||
                                        0)
                                    : 0
                                  ).toFixed(2)}
                                </span>
                              </div>
                            </div>
                          )}
                        </div>

                        {formData.method !== "credit" &&
                          formData.method !== "mixed" && (
                            <div className="bg-slate-800 border border-slate-600 rounded p-4 mt-4">
                              {/* <div className="text-xs uppercase tracking-wide text-slate-400 mb-2">Only for change amount</div> */}
                              <Label className="text-slate-300 mb-1">
                                Amount Received (cash):
                              </Label>
                              <Input
                                type="number"
                                value={formData.amount_received ?? ""}
                                onChange={(e) =>
                                  setFormData((prev) => ({
                                    ...prev,
                                    amount_received: e.target.value,
                                  }))
                                }
                                className="bg-slate-900 border-slate-700 text-white"
                                placeholder="0.00"
                              />
                              <div className="mt-">
                                <div className="mt-2 border border-yellow-500 rounded p-2 flex justify-between items-center">
                                  <span className="text-yellow-300 font-semibold text-lg">
                                    Change
                                  </span>
                                  <span className="font-mono text-2xl text-yellow-200">
                                    {change}
                                  </span>
                                </div>
                              </div>
                            </div>
                          )}

                        {formData.method === "mixed" && (
                          <div className="space-y-3">
                            <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                              <div>
                                <Label className="text-slate-300 mb-1">
                                  Cash
                                </Label>
                                <Input
                                  type="number"
                                  value={formData.cash_amount}
                                  onChange={(e) => {
                                    const val = e.target.value;
                                    const parsed = parseFloat(val) || 0;
                                    const card = parseFloat(formData.card_amount) || 0;
                                    const online = parseFloat(formData.online_amount) || 0;
                                    const fonepay = parseFloat(formData.fonepay_amount) || 0;
                                    const sum = parsed + card + online + fonepay;
                                    setFormData((prev) => ({
                                      ...prev,
                                      cash_amount: val,
                                      amount_paid: sum,
                                    }));
                                  }}
                                  className="bg-slate-800 border-slate-700 text-white"
                                />
                              </div>
                              <div>
                                <Label className="text-slate-300 mb-1">
                                  Online
                                </Label>
                                <Input
                                  type="number"
                                  value={formData.online_amount}
                                  onChange={(e) => {
                                    const val = e.target.value;
                                    const parsed = parseFloat(val) || 0;
                                    const cash = parseFloat(formData.cash_amount) || 0;
                                    const card = parseFloat(formData.card_amount) || 0;
                                    const fonepay = parseFloat(formData.fonepay_amount) || 0;
                                    const sum = cash + card + parsed + fonepay;
                                    setFormData((prev) => ({
                                      ...prev,
                                      online_amount: val,
                                      amount_paid: sum,
                                    }));
                                  }}
                                  className="bg-slate-800 border-slate-700 text-white"
                                />
                              </div>
                              <div>
                                <Label className="text-slate-300 mb-1">
                                  Card
                                </Label>
                                <Input
                                  type="number"
                                  value={formData.card_amount}
                                  onChange={(e) => {
                                    const val = e.target.value;
                                    const parsed = parseFloat(val) || 0;
                                    const cash = parseFloat(formData.cash_amount) || 0;
                                    const online = parseFloat(formData.online_amount) || 0;
                                    const fonepay = parseFloat(formData.fonepay_amount) || 0;
                                    const sum = cash + online + parsed + fonepay;
                                    setFormData((prev) => ({
                                      ...prev,
                                      card_amount: val,
                                      amount_paid: sum,
                                    }));
                                  }}
                                  className="bg-slate-800 border-slate-700 text-white"
                                />
                              </div>
                              <div>
                                <Label className="text-slate-300 mb-1">
                                  Fonepay
                                </Label>
                                <Input
                                  type="number"
                                  value={formData.fonepay_amount}
                                  onChange={(e) => {
                                    const val = e.target.value;
                                    const parsed = parseFloat(val) || 0;
                                    const cash = parseFloat(formData.cash_amount) || 0;
                                    const online = parseFloat(formData.online_amount) || 0;
                                    const card = parseFloat(formData.card_amount) || 0;
                                    const sum = cash + online + card + parsed;
                                    setFormData((prev) => ({
                                      ...prev,
                                      fonepay_amount: val,
                                      amount_paid: sum,
                                    }));
                                  }}
                                  className="bg-slate-800 border-slate-700 text-white"
                                />
                              </div>
                            </div>
                            <div className="flex justify-between text-xs text-slate-400">
                              <span>Breakdown Total</span>
                              <span className="font-mono">
                                {(
                                  (parseFloat(formData.cash_amount) || 0) +
                                  (parseFloat(formData.card_amount) || 0) +
                                  (parseFloat(formData.online_amount) || 0) +
                                  (parseFloat(formData.fonepay_amount) || 0)
                                ).toFixed(2)}
                              </span>
                            </div>
                            <div className="grid grid-cols-3 gap-3 text-xs">
                              {(() => {
                                const sum =
                                  (parseFloat(formData.cash_amount) || 0) +
                                  (parseFloat(formData.card_amount) || 0) +
                                  (parseFloat(formData.online_amount) || 0) +
                                  (parseFloat(formData.fonepay_amount) || 0);
                                return (
                                  <>
                                    <div className="bg-slate-800 border border-slate-700 rounded p-2 flex justify-between">
                                      <span className="text-slate-400">
                                        Remaining
                                      </span>
                                      <span className="font-mono">
                                        {(payable - sum).toFixed(2)}
                                      </span>
                                    </div>
                                    <div className="bg-slate-800 border border-slate-700 rounded p-2 flex justify-between">
                                      <span className="text-slate-400">
                                        Change
                                      </span>
                                      <span className="font-mono">
                                        {Math.max(0, sum - payable).toFixed(2)}
                                      </span>
                                    </div>
                                    <div className="bg-slate-800 border border-slate-700 rounded p-2 flex justify-between">
                                      <span className="text-slate-400">
                                        Balance
                                      </span>
                                      <span className="font-mono">
                                        {Math.max(0, payable - sum).toFixed(2)}
                                      </span>
                                    </div>
                                  </>
                                );
                              })()}
                            </div>
                          </div>
                        )}

                        {formData.method === "credit" && (
                          <div className="space-y-3">
                            <div>
                              <Label className="text-sm font-medium text-white mb-2">
                                Debtor
                              </Label>
                              <Popover
                                open={openDebtor}
                                onOpenChange={setOpenDebtor}
                              >
                                <PopoverTrigger asChild>
                                  <Button
                                    variant="outline"
                                    role="combobox"
                                    aria-expanded={openDebtor}
                                    className="w-full justify-between bg-slate-800 border-slate-700 text-white hover:bg-slate-700"
                                  >
                                    {formData.debtor
                                      ? debtors.find(
                                          (d) =>
                                            d.id.toString() === formData.debtor,
                                        )?.name
                                      : "Select a debtor..."}
                                    <ChevronsUpDown className="ml-2 h-4 w-4 shrink-0 opacity-50" />
                                  </Button>
                                </PopoverTrigger>
                                <PopoverContent className="w-full p-0 bg-slate-800 border-slate-700">
                                  <Command
                                    className="bg-slate-800 border-slate-700"
                                    required
                                  >
                                    <CommandInput
                                      placeholder="Search debtor..."
                                      className="bg-slate-800 text-white"
                                    />
                                    <CommandList>
                                      <CommandEmpty>
                                        No debtor found.
                                      </CommandEmpty>
                                      <CommandGroup>
                                        {debtors.map((debtor) => (
                                          <CommandItem
                                            key={debtor.id}
                                            onSelect={() => {
                                              setFormData((prev) => ({
                                                ...prev,
                                                debtor: debtor.id.toString(),
                                              }));
                                              setOpenDebtor(false);
                                            }}
                                            className="text-white hover:bg-slate-700"
                                          >
                                            <Check
                                              className={cn(
                                                "mr-2 h-4 w-4",
                                                formData.debtor ===
                                                  debtor.id.toString()
                                                  ? "opacity-100"
                                                  : "opacity-0",
                                              )}
                                            />
                                            {debtor.name}
                                          </CommandItem>
                                        ))}
                                        <CommandItem
                                          onSelect={() => {
                                            setShowNewDebtorDialog(true);
                                            setOpenDebtor(false);
                                          }}
                                          className="text-white hover:bg-slate-700"
                                        >
                                          <PlusCircle className="mr-2 h-4 w-4" />{" "}
                                          Add a new debtor
                                        </CommandItem>
                                      </CommandGroup>
                                    </CommandList>
                                  </Command>
                                </PopoverContent>
                              </Popover>
                            </div>
                            <div className="flex gap-5">
                              <div>
                                <Label className="text-slate-300 mb-1">
                                  Amount paid
                                </Label>
                                <Input
                                  type="number"
                                  required
                                  value={formData.amount_paid}
                                  onChange={(e) =>
                                    setFormData((prev) => ({
                                      ...prev,
                                      amount_paid: e.target.value,
                                    }))
                                  }
                                  className="bg-slate-800 border-slate-700 text-white"
                                />
                              </div>
                              <div>
                                <Label className="text-slate-300 mb-1">
                                  Credited Amount
                                </Label>
                                <Input
                                  type="number"
                                  value={formData.credited_amount}
                                  readOnly
                                  className="bg-slate-800 border-slate-700 text-white"
                                />
                              </div>
                            </div>
                            {paymentToast && (
                              <div className="mt-2 bg-yellow-600/20 border border-yellow-600 text-yellow-200 text-sm px-3 py-2 rounded flex justify-between items-center">
                                <span>{paymentToast}</span>
                                <button
                                  type="button"
                                  onClick={() => setPaymentToast("")}
                                  className="text-xs underline"
                                >
                                  dismiss
                                </button>
                              </div>
                            )}
                          </div>
                        )}
                        <div className="flex justify-end pt-2">
                          {/* Hidden submit to allow Enter key inside inputs to submit */}
                          <button
                            type="submit"
                            className="hidden"
                            aria-hidden="true"
                          ></button>
                        </div>
                      </form>
                    </div>
                  </div>
                </div>

                {/* Footer */}
                <div className="px-6 py-2 border-t border-slate-800 flex justify-between items-center bg-slate-900">
                  <div className="text-xs text-slate-400">
                    Press Enter to confirm • Esc to cancel
                  </div>
                  <div className="flex gap-3">
                    <Button
                      type="button"
                      variant="outline"
                      className="bg-slate-800 border-slate-700 text-white"
                      onClick={() => setShowPaymentDialog(false)}
                    >
                      Cancel
                    </Button>
                    <Button
                      type="submit"
                      onClick={handleSubmit}
                      className="bg-green-600 hover:bg-green-700 text-white"
                      disabled={
                        subLoading ||
                        (!useLoyaltyPoints &&
                          formData.method !== "mixed" &&
                          requiresPaymentInput &&
                          (formData.amount_paid === null ||
                            formData.amount_paid === ""))
                      }
                    >
                      Confirm & Submit
                    </Button>
                  </div>
                </div>
              </DialogContent>
            </Dialog>

            {/* Settings Dialog */}
            <Dialog
              open={showSettingsDialog}
              onOpenChange={setShowSettingsDialog}
            >
              <DialogContent className="sm:max-w-[425px] bg-slate-800 text-white">
                <DialogHeader>
                  <DialogTitle>Transaction Settings</DialogTitle>
                  <DialogDescription className="text-slate-300">
                    Configure master discount to apply across all sale lines.
                  </DialogDescription>
                </DialogHeader>
                <div className="grid gap-4 py-4">
                  <div className="grid grid-cols-4 items-center gap-4">
                    <Label
                      htmlFor="master_discount"
                      className="text-right text-white"
                    >
                      Master Discount (%)
                    </Label>
                    <Input
                      id="master_discount"
                      type="number"
                      min={0}
                      max={100}
                      step="0.01"
                      value={masterDiscount}
                      onChange={(e) => setMasterDiscount(e.target.value)}
                      className="col-span-3 bg-slate-700 border-slate-600 text-white"
                      placeholder="e.g., 5"
                    />
                  </div>
                </div>
                <DialogFooter>
                  <Button
                    type="button"
                    variant="outline"
                    className="bg-slate-600 hover:bg-slate-500 text-white"
                    onClick={() => setShowSettingsDialog(false)}
                  >
                    Close
                  </Button>
                  <Button
                    type="button"
                    className="bg-red-600 hover:bg-red-700 text-white"
                    onClick={() => {
                      unapplyDiscountFromAll();
                      setShowSettingsDialog(false);
                    }}
                  >
                    Unapply to All
                  </Button>
                  <Button
                    type="button"
                    className="bg-green-600 hover:bg-green-700 text-white"
                    onClick={() => {
                      applyMasterDiscountToAll();
                      setShowSettingsDialog(false);
                    }}
                  >
                    Apply to All
                  </Button>
                </DialogFooter>
              </DialogContent>
            </Dialog>

            <Dialog
              open={showNewBrandDialog}
              onOpenChange={setShowNewBrandDialog}
            >
              <DialogContent className="sm:max-w-[425px] bg-slate-800 text-white">
                <DialogHeader>
                  <DialogTitle>Add New Category</DialogTitle>
                  <DialogDescription>
                    Enter the name of the new category you want to add.
                  </DialogDescription>
                </DialogHeader>
                <div className="grid gap-4 py-4">
                  <div className="grid grid-cols-4 items-center gap-4">
                    <Label
                      htmlFor="newBrandName"
                      className="text-right text-white"
                    >
                      Category Name
                    </Label>
                    <Input
                      id="newBrandName"
                      value={newBrandName}
                      onChange={handleNewBrandChange}
                      className="col-span-3 bg-slate-700 border-slate-600 text-white"
                      placeholder="Enter brand name"
                    />
                  </div>
                </div>
                <DialogFooter>
                  <Button
                    type="button"
                    onClick={handleAddBrand}
                    className="bg-green-600 hover:bg-green-700 text-white"
                  >
                    Add Category
                  </Button>
                </DialogFooter>
              </DialogContent>
            </Dialog>

            <Dialog
              open={showNewCustomerDialog}
              onOpenChange={setShowNewCustomerDialog}
            >
              <DialogContent className="sm:max-w-[425px] bg-slate-800 text-white">
                <DialogHeader>
                  <DialogTitle>Customer Not Found</DialogTitle>
                  <DialogDescription>
                    This customer doesn't exist. Enter their phone number to
                    create a new customer.
                  </DialogDescription>
                </DialogHeader>
                <div className="grid gap-4 py-4">
                  <div className="grid grid-cols-4 items-center gap-4">
                    <Label htmlFor="customer_phone" className="text-right">
                      Phone
                    </Label>
                    <Input
                      id="customer_phone"
                      value={newCustomerData.phone_number}
                      onChange={(e) =>
                        setNewCustomerData({
                          ...newCustomerData,
                          phone_number: e.target.value,
                        })
                      }
                      className="col-span-3 bg-slate-700 border-slate-600 text-white"
                      placeholder="Enter phone number"
                    />
                  </div>
                </div>
                <DialogFooter>
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => setShowNewCustomerDialog(false)}
                    className="bg-slate-600 hover:bg-slate-500 text-white"
                  >
                    Cancel
                  </Button>
                  <Button
                    type="button"
                    onClick={handleCreateCustomer}
                    className="bg-green-600 hover:bg-green-700 text-white"
                  >
                    Create Customer
                  </Button>
                </DialogFooter>
              </DialogContent>
            </Dialog>
          </div>
        </div>
      </div>
    </div>
  );
}

export default AllSalesTransactionForm;

// Mixed Payment Dialog — appended to file for clarity
// (keeps UI code in same component file per request; no global CSS changes)
