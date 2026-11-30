"use client";

import React, { useState, useEffect } from "react";
import useAxios from "../utils/useAxios";
import { useNavigate, useParams } from "react-router-dom";
import { Button } from "./ui/button";
import {
  Dialog,
  DialogTrigger,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogClose,
} from "./ui/dialog";
import { Input } from "./ui/input";
import { Label } from "./ui/label";
import { PlusCircle, Trash2, Check, ChevronsUpDown, ArrowLeft } from "lucide-react";
import { cn } from "../lib/utils";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "./ui/command";
import { Popover, PopoverContent, PopoverTrigger } from "./ui/popover";
import Sidebar from "./allsidebar";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "./ui/select";
import NewProductDialog from "./newProductDialog";
import { Checkbox } from "./ui/checkbox";
import AllSalesTransactionForm from "./allsalestransactionform";

export default function EditAllSalesTransactionForm() {
  // return <AllSalesTransactionForm isEdit />;

  const api = useAxios();
  const navigate = useNavigate();
  const { branchId, salesId } = useParams();

  const [originalSalesData, setOriginalSalesData] = useState(null);
  const [formData, setFormData] = useState({
    date: "",
    name: "",
    phone_number: "",
    bill_no: "",
    remark: "",
    branch: branchId,
    sales: [],
    method: "cash",
    cash_amount: 0,
    card_amount: 0,
    online_amount: 0,
    fonepay_amount: 0,
    debtor: "",
    amount_paid: "",
    credited_amount: "",
    is_ncm: false,
    prepaid: false,
    prepaid_target: "online",
    delivery_charge: "",
    cod_amount: "",
  });

  // Data lists
  const [products, setProducts] = useState([]);
  const [brands, setBrands] = useState([]);
  const [debtors, setDebtors] = useState([]);
  const [branchList, setBranchList] = useState([]);
  const [userBranch, setUserBranch] = useState({});

  // UI state
  const [openProduct, setOpenProduct] = useState([]);
  const [openBrand, setOpenBrand] = useState(false);
  const [openDebtor, setOpenDebtor] = useState(false);
  const [showNewProductDialog, setShowNewProductDialog] = useState(false);
  const [showNewBrandDialog, setShowNewBrandDialog] = useState(false);
  const [showNewDebtorDialog, setShowNewDebtorDialog] = useState(false);

  const [vendors, setVendors] = useState([]); // New vendors state
  // New entity data
  const [newProductData, setNewProductData] = useState({ name: "", brand: "" });
  const [newBrandName, setNewBrandName] = useState("");
  const [newDebtorData, setNewDebtorData] = useState({
    name: "",
    phone_number: "",
    due: "",
    branch: branchId, // Assuming debtor belongs to the same branch
  });

  // Loading and errors
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [subLoading, setSubLoading] = useState(false);
  const [returns, setReturns] = useState([]);
  const [returned, setReturned] = useState(false);
  const [customerTotal, setCustomerTotal] = useState("");

  // Delete confirmation (kept minimal)
  const [isChecked, setIsChecked] = useState(false);
  const [isDialogOpen, setIsDialogOpen] = useState(false);
  const [modifyStock, setModifyStock] = useState(true);

  // Return dialog state
  const [returnDialogOpen, setReturnDialogOpen] = useState(false);
  const [currentReturnSale, setCurrentReturnSale] = useState(null);
  const [returnQuantity, setReturnQuantity] = useState("");

  // Computed fields
  const [subtotal, setSubtotal] = useState(0);
  const [totalDiscount, setTotalDiscount] = useState(0);
  const [totalAmount, setTotalAmount] = useState(0);
  // Mixed payment dialog states
  const [showMixedDialog, setShowMixedDialog] = useState(false);
  const [prevMethod, setPrevMethod] = useState("");
  const [mixedOptions, setMixedOptions] = useState({ cash: true, online: true, card: false, fonepay: false });
  const [mixedAmounts, setMixedAmounts] = useState({ cash_amount: "", card_amount: "", online_amount: "", fonepay_amount: "" });
  const [mixedError, setMixedError] = useState("");


  // Fetch initial data: products, brands, transaction, debtors
  useEffect(() => {
    async function fetchData() {
      try {
        const [prodRes, brandRes, saleRes, debtorRes, vendorRes] = await Promise.all([
          api.get(`allinventory/product/branch/${branchId}/`),
          api.get(`allinventory/brand/branch/${branchId}/`),
          api.get(`alltransaction/salestransaction/${salesId}/`),
          api.get(`alltransaction/debtors/branch/${branchId}/`),
          api.get(`alltransaction/vendor/branch/${branchId}/`),
        ]);
        setProducts(prodRes.data);
        setBrands(brandRes.data);
        setDebtors(debtorRes.data);
        setVendors(vendorRes.data);

        const data = saleRes.data;
        console.log("HERE IS THE SALES DATA", data);
        setMixedAmounts({
          cash_amount: data.cash_amount?.toString() || "0",
          card_amount: data.card_amount?.toString() || "0",
          online_amount: data.online_amount?.toString() || "0",
          fonepay_amount: data.fonepay_amount?.toString() || "0",
        });
        setOriginalSalesData(data);
        setFormData({
          date: data.date,
          name: data.name,
          phone_number: data.phone_number,
          bill_no: data.bill_no,
          remark: data.remark || "",
          branch: data.branch?.toString() || "",
          sales: data.sales.map((s) => {
            // Determine discount type based on the original discount amount
            const lineSubtotal = s.quantity * s.unit_price;
            const discountAmount = s.discount || 0;
            let discountType = "percent";
            let discountValue = "0";
            
            if (discountAmount > 0) {
              // If the discount amount is a nice percentage (like 5%, 10%, etc.), treat as percent
              const calculatedPercent = (discountAmount * 100 / lineSubtotal);
              if (Math.abs(calculatedPercent - Math.round(calculatedPercent)) < 0.01) {
                discountType = "percent";
                discountValue = calculatedPercent.toFixed(2);
              } else {
                // Otherwise treat as amount
                discountType = "amount";
                discountValue = discountAmount.toString();
              }
            }
            
            return {
              ...s,
              product: s.product.toString(),
              unit_price: s.unit_price.toString(),
              quantity: s.quantity.toString(),
              discount_type: discountType,
              discount_value: discountValue,
              line_subtotal: lineSubtotal.toString(),
              total_price: s.total_price.toString(),
              returned: s.returned,
            };
          }),
          method: data.method,
          cash_amount: data.cash_amount ?? 0,
          card_amount: data.card_amount ?? 0,
          online_amount: data.online_amount ?? 0,
          fonepay_amount: data.fonepay_amount ?? 0,
          debtor: data.debtor,
          amount_paid: data.amount_paid,
          credited_amount: data.credited_amount?.toString() || "",
          is_ncm: Boolean(data.is_ncm),
          prepaid: Boolean(data.prepaid),
          prepaid_target: data.prepaid_target || "online",
          delivery_charge: data.delivery_charge?.toString() || "",
          cod_amount: data.cod_amount?.toString() || "",
        });
        setOpenProduct(new Array(data.sales.length).fill(false));
        setLoading(false);
      } catch (err) {
        console.error(err);
        setError("Failed to fetch data");
        setLoading(false);
      }
    }
    fetchData();
  }, []);

  // Fetch branch info
  useEffect(() => {
    async function fetchBranch() {
      try {
        const [blRes, ubRes] = await Promise.all([
          api.get("enterprise/branch/"),
          api.get("enterprise/getbranch/"),
        ]);
        setBranchList(blRes.data);
        setUserBranch(ubRes.data);
        if (ubRes.data.id) {
          setFormData((prev) => ({
            ...prev,
            branch: ubRes.data.id.toString(),
          }));
        }
      } catch (err) {
        console.error(err);
      }
    }
    fetchBranch();
  }, []);

  // Detect if any sale already returned
  useEffect(() => {
    originalSalesData?.sales.forEach((s) => {
      if (s.returned) setReturned(true);
    });
  }, [originalSalesData]);

  // Calculate subtotal and total discount
  useEffect(() => {
    let newSubtotal = 0;
    let newTotalDiscount = 0;
    formData.sales.forEach((s) => {
      const qty = parseFloat(s.quantity) || 0;
      const price = parseFloat(s.unit_price) || 0;
      const lineSub = qty * price;
      newSubtotal += lineSub;
      
      if (s.discount_type === "percent") {
        const percent = Math.min(Math.max(parseFloat(s.discount_value) || 0, 0), 100);
        newTotalDiscount += lineSub * percent / 100;
      } else if (s.discount_type === "amount") {
        const amount = Math.min(Math.max(parseFloat(s.discount_value) || 0, 0), lineSub);
        newTotalDiscount += amount;
      }
    });
    setSubtotal(newSubtotal);
    setTotalDiscount(newTotalDiscount);
    setTotalAmount(newSubtotal - newTotalDiscount);
  }, [formData.sales]);

  // Update credited_amount when amount_paid changes
  useEffect(() => {
    setFormData((prev) => ({
      ...prev,
      credited_amount: (
        totalAmount - (parseFloat(prev.amount_paid) || 0)
      ).toFixed(2),
    }));
  }, [formData.amount_paid, totalAmount]);

  // Keep single-method amounts in sync with amount_paid
  useEffect(() => {
    setFormData((prev) => {
      if (prev.method === "mixed" || prev.method === "credit") return prev;
      const paid = parseFloat(prev.amount_paid) || 0;
      return {
        ...prev,
        cash_amount: prev.method === "cash" ? paid : 0,
        card_amount: prev.method === "card" ? paid : 0,
        online_amount: prev.method === "online" ? paid : 0,
        fonepay_amount: prev.method === "fonepay" ? paid : 0,
      };
    });
  }, [formData.amount_paid, formData.method]);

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
  }, [formData.is_ncm, formData.prepaid, formData.prepaid_target, totalAmount, formData.delivery_charge]);

  // Handlers
  // Checkbox confirmation handlers
  const handleCheckboxClick = () => {
    // Open confirmation dialog when checking
    if (!isChecked) {
      setIsDialogOpen(true);
    } else {
      // Unchecking resets selection
      setIsChecked(false);
      setModifyStock(true);
    }
  };
  const handleConfirm = () => {
    // User confirmed not to modify stock
    setIsChecked(true);
    setModifyStock(false);
    setIsDialogOpen(false);
  };
  const handleCancel = () => {
    // Close confirmation without changing checkbox
    setIsDialogOpen(false);
  };

  // Modify Stock UI removed; always restore stock on delete.

  // Handlers
  const calculateTotalPrice = (price, qty) => price * qty;

  // Recalculate a single line based on percentage discount
  const recalcLine = (line) => {
    const qty = parseFloat(line.quantity) || 0;
    const price = parseFloat(line.unit_price) || 0;
    const lineSubtotal = qty * price;
    let discountAmt = 0;
    
    if (line.discount_type === "percent") {
      let percent = parseFloat(line.discount_value) || 0;
      if (percent < 0) percent = 0;
      if (percent > 100) percent = 100;
      discountAmt = lineSubtotal * percent / 100;
    } else if (line.discount_type === "amount") {
      let amount = parseFloat(line.discount_value) || 0;
      if (amount < 0) amount = 0;
      if (amount > lineSubtotal) amount = lineSubtotal;
      discountAmt = amount;
    }
    
    line.line_subtotal = lineSubtotal ? lineSubtotal.toFixed(2) : "";
    line.total_price = lineSubtotal ? (lineSubtotal - discountAmt).toFixed(2) : "";
  };

// add this alongside your other handlers
const handleNewProductVendorChange = (ids) => {
  setNewProductData(prev => ({ ...prev, vendor: ids }));
};


  const handleChange = (e) => {
    const { name, value } = e.target;
    setFormData({ ...formData, [name]: value });
  };

  const handleSaleChange = (index, e) => {
    if (formData.sales[index].returned) return;
    const { name, value } = e.target;
    const updated = [...formData.sales];
    updated[index] = { ...updated[index], [name]: value };
    recalcLine(updated[index]);
    setFormData({ ...formData, sales: updated });
  };

  const handleDiscountTypeChange = (index, value) => {
    if (formData.sales[index].returned) return;
    const updated = [...formData.sales];
    updated[index] = { ...updated[index], discount_type: value, discount_value: "" };
    recalcLine(updated[index]);
    setFormData({ ...formData, sales: updated });
  };

  const handleProductChange = (index, value) => {
    if (value === "new") {
      setShowNewProductDialog(true);
    } else {
      const prod = products.find((p) => p.id.toString() === value);
      const updated = [...formData.sales];
      updated[index] = {
        ...updated[index],
        product: value,
        unit_price: prod
          ? prod.selling_price.toString()
          : updated[index].unit_price,
      };
      recalcLine(updated[index]);
      setFormData({ ...formData, sales: updated });
    }
    const op = [...openProduct];
    op[index] = false;
    setOpenProduct(op);
  };

  // Mixed payment helpers
  const handlePaymentMethodChange = (value) => {
    if (value === "mixed") {
  // open with prefilled values if any
  openMixedDialogPrefilled();
      return;
    }
    const paid = parseFloat(formData.amount_paid) || 0;
    setFormData({
      ...formData,
      method: value,
      cash_amount: value === "cash" ? paid : 0,
      card_amount: value === "card" ? paid : 0,
      online_amount: value === "online" ? paid : 0,
      fonepay_amount: value === "fonepay" ? paid : 0,
    });
  };

  const handleMixedOptionToggle = (opt) => {
    const newOpts = { ...mixedOptions, [opt]: !mixedOptions[opt] };
    setMixedOptions(newOpts);
    const next = {
      cash_amount: newOpts.cash ? mixedAmounts.cash_amount : "",
      card_amount: newOpts.card ? mixedAmounts.card_amount : "",
      online_amount: newOpts.online ? mixedAmounts.online_amount : "",
      fonepay_amount: newOpts.fonepay ? mixedAmounts.fonepay_amount : "",
    };
    setMixedAmounts(next);
    recalcMixedRemainder(next, newOpts);
  };

  const handleMixedAmountChange = (field, value) => {
    const updated = { ...mixedAmounts, [field]: value };
    setMixedAmounts(updated);
    setMixedError("");
    recalcMixedRemainder(updated);
  };

  // Open Mixed dialog prefilled from current split amounts
  const openMixedDialogPrefilled = () => {
    setPrevMethod(formData.method);
    const cash = Number(formData.cash_amount) || 0;
    const card = Number(formData.card_amount) || 0;
    const online = Number(formData.online_amount) || 0;
    const fonepay = Number(formData.fonepay_amount) || 0;
    const opts = {
      cash: cash > 0,
      card: card > 0,
      online: online > 0,
      fonepay: fonepay > 0,
    };
    if (!opts.cash && !opts.card && !opts.online && !opts.fonepay) {
      opts.cash = true;
      opts.online = true;
      opts.fonepay = false;
    }
    setMixedOptions(opts);
    setMixedAmounts({
      cash_amount: opts.cash ? String(cash) : "",
      card_amount: opts.card ? String(card) : "",
      online_amount: opts.online ? String(online) : "",
      fonepay_amount: opts.fonepay ? String(fonepay) : "",
    });
    setMixedError("");
    setShowMixedDialog(true);
  };

  const recalcMixedRemainder = (amountsObj, optionsObj = mixedOptions) => {
    const base = parseFloat(formData.amount_paid) || 0;
    const order = ["cash_amount", "online_amount", "card_amount", "fonepay_amount"];
    const enabled = order.filter((k) => {
      if (k === "cash_amount") return optionsObj.cash;
      if (k === "online_amount") return optionsObj.online;
      if (k === "card_amount") return optionsObj.card;
      return optionsObj.fonepay;
    });
    if (enabled.length < 2) return;
    if (enabled.length === 2) {
      const firstKey = enabled[0];
      const secondKey = enabled[1];
      const firstVal = parseFloat(amountsObj[firstKey]);
      if (isNaN(firstVal)) {
        setMixedAmounts((prev) => ({ ...prev, [secondKey]: "" }));
        return;
      }
      const remainder = base - firstVal;
      const patch = remainder < 0 ? 0 : remainder;
      if (remainder < 0) setMixedError(`Entered amounts exceed amount paid by NPR ${Math.abs(remainder).toFixed(2)}. Adjust the first field.`);
      setMixedAmounts((prev) => ({ ...prev, [secondKey]: patch.toFixed(2) }));
      return;
    }
    if (enabled.length === 3) {
      const firstKey = enabled[0];
      const secondKey = enabled[1];
      const thirdKey = enabled[2];
      const firstVal = parseFloat(amountsObj[firstKey]);
      const secondVal = parseFloat(amountsObj[secondKey]);
      if (isNaN(firstVal) || isNaN(secondVal)) {
        setMixedAmounts((prev) => ({ ...prev, [thirdKey]: "" }));
        return;
      }
      const remainder = base - firstVal - secondVal;
      const patch = remainder < 0 ? 0 : remainder;
      if (remainder < 0) setMixedError(`Entered amounts exceed amount paid by NPR ${Math.abs(remainder).toFixed(2)}. Adjust the first two fields.`);
      setMixedAmounts((prev) => ({ ...prev, [thirdKey]: patch.toFixed(2) }));
    }
  };
  console.log("MIXED AMOUNTS:", mixedAmounts);
  const confirmMixed = () => {
    const cash = mixedOptions.cash ? (parseFloat(mixedAmounts.cash_amount) || 0) : 0;
    const card = mixedOptions.card ? (parseFloat(mixedAmounts.card_amount) || 0) : 0;
    const online = mixedOptions.online ? (parseFloat(mixedAmounts.online_amount) || 0) : 0;
    const fonepay = mixedOptions.fonepay ? (parseFloat(mixedAmounts.fonepay_amount) || 0) : 0;
    const sum = cash + card + online + fonepay;
    const finalAmount = parseFloat(formData.amount_paid) || 0;
    if (Math.abs(sum - finalAmount) > 0.005) {
      setMixedError(`Sum of mixed amounts (NPR ${sum.toFixed(2)}) must equal Amount Paid (NPR ${finalAmount.toFixed(2)})`);
      return;
    }
    setFormData({ ...formData, method: "mixed", cash_amount: cash, card_amount: card, online_amount: online, fonepay_amount: fonepay });
    setShowMixedDialog(false);
  };

  const cancelMixed = () => {
    setShowMixedDialog(false);
    setMixedError("");
    setFormData({ ...formData, method: prevMethod });
  };

  const appendReturn = (id) => {
    setReturns((r) => [...r, id]);
    setFormData((prev) => ({
      ...prev,
      sales: prev.sales.map((s) =>
        s.id === id ? { ...s, returned: true } : s
      ),
    }));
  };

  const handleReturn = async (e) => {
    e.preventDefault();
    setSubLoading(true);
    try {
      const returnedAmount = returns.reduce((sum, returnedItem) => {
        const matchedSale = formData.sales.find((sale) => sale.id === returnedItem.id);
        if (!matchedSale) {
          return sum;
        }
        const qty = parseFloat(returnedItem.quantity) || 0;
        const saleQty = parseFloat(matchedSale.quantity) || 0;
        const saleTotal = parseFloat(matchedSale.total_price) || 0;
        const perUnit = saleQty > 0 ? saleTotal / saleQty : (parseFloat(matchedSale.unit_price) || 0);
        return sum + qty * perUnit;
      }, 0);

      await api.post("alltransaction/sales-return/", {
        returns: returns, // Changed to send array of {id, quantity}
        sales_transaction_id: salesId,
        branch: branchId,
      });
      navigate(`/sales/exchange/form/branch/${branchId}`, {
        state: {
          previous_balance: Number(returnedAmount.toFixed(2)),
          source_sales_id: salesId,
          returned_lines: returns,
          phone_number: formData.phone_number,
        },
      });
    } catch (err) {
      console.error(err);
      setError("Failed to process return. Please try again.");
    } finally {
      setSubLoading(false);
    }
  };

  // Modified return handlers
  const handleReturnClick = (sale) => {
    setCurrentReturnSale(sale);
    setReturnQuantity("");
    setReturnDialogOpen(true);
  };

  const handleReturnConfirm = () => {
    if (!currentReturnSale || !returnQuantity) return;

    const qty = parseFloat(returnQuantity);
    const maxQty = parseFloat(currentReturnSale.quantity);

    if (qty <= 0 || qty > maxQty) {
      setError(`Return quantity must be between 1 and ${maxQty}`);
      return;
    }

    setReturns((r) => [
      ...r,
      {
        id: currentReturnSale.id,
        quantity: qty,
      },
    ]);

    setFormData((prev) => ({
      ...prev,
      sales: prev.sales.map((s) =>
        s.id === currentReturnSale.id ? { ...s, returned: true } : s
      ),
    }));

    setReturnDialogOpen(false);
    setCurrentReturnSale(null);
    setReturnQuantity("");
  };

  const handleAddSale = () => {
    setFormData({
      ...formData,
      sales: [
        ...formData.sales,
        {
          product: "",
          unit_price: "",
          quantity: "",
          discount_type: "percent",
          discount_value: "",
          line_subtotal: "",
          total_price: "",
          returned: false,
        },
      ],
    });
    setOpenProduct((o) => [...o, false]);
  };

  const handleRemoveSale = (index) => {
    if (formData.sales[index].returned) return;
    setFormData({
      ...formData,
      sales: formData.sales.filter((_, i) => i !== index),
    });
    setOpenProduct((o) => o.filter((_, i) => i !== index));
  };

  const handleDelete = async () => {
    try {
      setSubLoading(true);
      await api.delete(`alltransaction/salestransaction/${salesId}/?flag=true`);
      navigate("/sales/branch/" + branchId);
    } catch (err) {
      console.error(err);
      setError("Failed to delete sales transaction. Please try again.");
      setSubLoading(false);
    }
  };

  const handleAddProduct = async (e) => {
    e.preventDefault();
    try {
      const res = await api.post("allinventory/product/", newProductData);
      setProducts((p) => [...p, res.data]);
      setNewProductData({ name: "", brand: "", branch: branchId });
      setShowNewProductDialog(false);
    } catch (err) {
      console.error(err);
      setError("Failed to add new product");
    }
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
    setOpenBrand(false);
  };

  const handleAddBrand = async (e) => {
    e.preventDefault();
    try {
      const res = await api.post("allinventory/brand/", { name: newBrandName, branch: branchId });
      setBrands((b) => [...b, res.data]);
      setNewBrandName("");
      setShowNewBrandDialog(false);
      setNewProductData((prev) => ({ ...prev, brand: res.data.id.toString() }));
    } catch (err) {
      console.error(err);
      setError("Failed to add new brand");
    }
  };

  const addNewDebtor = async () => {
    try {
      const res = await api.post("alltransaction/debtors/", newDebtorData);
      setDebtors((d) => [...d, res.data]);
      setFormData((prev) => ({ ...prev, debtor: res.data.id }));
      setNewDebtorData({ name: "", phone_number: "", due: "", branch: branchId });
      setShowNewDebtorDialog(false);
    } catch (err) {
      console.error(err);
      setError("Failed to add debtor");
    }
  };

  const handleCheck = async (e, phone_number) => {
    try {
      const res = await api.get(
        "alltransaction/customer-total/" + phone_number + "/"
      );
      console.log(res.data);
      setCustomerTotal(res.data);
    } catch (error) {
      console.error("Error fetching data:", error);
      setError("Failed to fetch data");
    }
  };
  const hasFormChanged = () => {
    if (!originalSalesData) return false;
    // compare top-level fields
    if (
      formData.date !== originalSalesData.date ||
      formData.name !== originalSalesData.name ||
      formData.phone_number !== originalSalesData.phone_number?.toString() ||
      formData.bill_no !== originalSalesData.bill_no ||
      String(formData.remark || "") !== String(originalSalesData.remark ?? "") ||
      formData.branch !== originalSalesData.branch?.toString() ||
      formData.method !== originalSalesData.method ||
      formData.debtor !== originalSalesData.debtor ||
      formData.amount_paid !== originalSalesData.amount_paid ||
      Boolean(formData.is_ncm) !== Boolean(originalSalesData.is_ncm) ||
      Boolean(formData.prepaid) !== Boolean(originalSalesData.prepaid) ||
      (formData.prepaid_target || "online") !== (originalSalesData.prepaid_target || "online") ||
      String(formData.delivery_charge || "") !== String(originalSalesData.delivery_charge ?? "") ||
      String(formData.cod_amount || "") !== String(originalSalesData.cod_amount ?? "") ||
      formData.sales.length !== originalSalesData.sales.length
    )
      return true;

    // compare split amounts (enable Update when mixed split changed)
    const origCash = Number(originalSalesData.cash_amount || 0);
    const origCard = Number(originalSalesData.card_amount || 0);
    const origOnline = Number(originalSalesData.online_amount || 0);
    const origFonepay = Number(originalSalesData.fonepay_amount || 0);
    if (
      Number(formData.cash_amount || 0) !== origCash ||
      Number(formData.card_amount || 0) !== origCard ||
      Number(formData.online_amount || 0) !== origOnline ||
      Number(formData.fonepay_amount || 0) !== origFonepay
    ) {
      return true;
    }
    // compare each sale
    for (let i = 0; i < formData.sales.length; i++) {
      const s = formData.sales[i];
      const o = originalSalesData.sales[i];
      
      // Calculate original discount values for comparison
      const lineSubtotal = o.quantity * o.unit_price;
      const originalDiscountAmount = o.discount || 0;
      let originalDiscountType = "percent";
      let originalDiscountValue = "0";
      
      if (originalDiscountAmount > 0) {
        const calculatedPercent = (originalDiscountAmount * 100 / lineSubtotal);
        if (Math.abs(calculatedPercent - Math.round(calculatedPercent)) < 0.01) {
          originalDiscountType = "percent";
          originalDiscountValue = calculatedPercent.toFixed(2);
        } else {
          originalDiscountType = "amount";
          originalDiscountValue = originalDiscountAmount.toString();
        }
      }
      
      if (
        s.product !== o.product.toString() ||
        s.unit_price !== o.unit_price.toString() ||
        s.quantity !== o.quantity.toString() ||
        s.discount_type !== originalDiscountType ||
        s.discount_value !== originalDiscountValue ||
        s.total_price !== o.total_price.toString()
      )
        return true;
    }
    return false;
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setSubLoading(true);
    try {
      // Prepare lines (ensure discount amount computed)
      const preparedSales = formData.sales.map((line) => {
        const clone = { ...line };
        recalcLine(clone);
        const qty = parseFloat(clone.quantity) || 0;
        const price = parseFloat(clone.unit_price) || 0;
        const lineSubtotal = qty * price;
        
        let discountAmt = 0;
        if (clone.discount_type === "percent") {
          const percent = Math.min(Math.max(parseFloat(clone.discount_value) || 0, 0), 100);
          discountAmt = lineSubtotal * percent / 100;
        } else if (clone.discount_type === "amount") {
          discountAmt = Math.min(Math.max(parseFloat(clone.discount_value) || 0, 0), lineSubtotal);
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
      const payload = {
        ...formData,
        sales: preparedSales,
        subtotal: subtotal,
        total_amount: totalAmount,
        is_ncm: Boolean(formData.is_ncm),
        delivery_charge: formData.is_ncm ? (parseFloat(formData.delivery_charge) || 0) : 0,
        cod_amount: formData.is_ncm ? (parseFloat(formData.cod_amount) || 0) : 0,
        cash_amount: Number(formData.cash_amount) || 0,
        card_amount: Number(formData.card_amount) || 0,
        online_amount: Number(formData.online_amount) || 0,
        fonepay_amount: Number(formData.fonepay_amount) || 0,
      };

      const originalTotal = totalAmount;
      const deliveryChargeValue = parseFloat(formData.delivery_charge) || 0;
      const rawPaid = formData.is_ncm
        ? (formData.prepaid ? ((parseFloat(originalTotal) || 0) + deliveryChargeValue) : 0)
        : formData.method === "mixed"
        ? (parseFloat(formData.cash_amount) || 0) + (parseFloat(formData.card_amount) || 0) + (parseFloat(formData.online_amount) || 0) + (parseFloat(formData.fonepay_amount) || 0)
        : (parseFloat(formData.amount_paid) || 0);

      payload.amount_paid = rawPaid;

      if (formData.is_ncm && formData.prepaid) {
        const prepaidTotal = (parseFloat(originalTotal) || 0) + deliveryChargeValue;
        const prepaidMethod = formData.prepaid_target === "credit" ? "credit" : formData.prepaid_target;
        payload.method = prepaidMethod;
        payload.amount_paid = prepaidTotal;
        payload.cash_amount = 0;
        payload.online_amount = 0;
        payload.card_amount = 0;
        payload.fonepay_amount = 0;
        payload.credited_amount = 0;

        if (formData.prepaid_target === "cash") payload.cash_amount = prepaidTotal;
        else if (formData.prepaid_target === "online") payload.online_amount = prepaidTotal;
        else if (formData.prepaid_target === "card") payload.card_amount = prepaidTotal;
        else if (formData.prepaid_target === "fonepay") payload.fonepay_amount = prepaidTotal;
        else if (formData.prepaid_target === "credit") payload.credited_amount = prepaidTotal;
      } else if (formData.is_ncm && !formData.prepaid) {
        payload.amount_paid = 0;
      } else if (formData.method === "cash") {
        payload.cash_amount = payload.amount_paid;
      } else if (formData.method === "online") {
        payload.online_amount = payload.amount_paid;
      } else if (formData.method === "card") {
        payload.card_amount = payload.amount_paid;
      } else if (formData.method === "fonepay") {
        payload.fonepay_amount = payload.amount_paid;
      }

      await api.patch(`alltransaction/salestransaction/${salesId}/`, payload);
      navigate("/sales/branch/" + branchId);
    } catch (err) {
      console.error(err);
      setError("Failed to update sales transaction. Please try again.");
    } finally {
      setSubLoading(false);
    }
  };

  if (loading)
    return (
      <div className="text-white bg-gradient-to-br flex items-center justify-center from-slate-900 to-slate-800 min-h-screen">
        Loading...
      </div>
    );

  return (
    <div className="min-h-screen flex flex-col lg:flex-row bg-gradient-to-br from-slate-900 to-slate-800">
      <Sidebar />
      <div className="flex-1 p-4 lg:ml-64">
        <div className="flex justify-end mt-10 lg:mt-3">
          <Button
            onClick={() => navigate("/sales/branch/" + branchId)}
            variant="outline"
            className="mb-4 w-full sm:w-auto px-5 text-black border-white hover:bg-gray-700 hover:text-white"
          >
            <ArrowLeft className="mr-2 h-4 w-3" /> Back to Sales
          </Button>
        </div>
        <div className="max-w-4xl mx-auto bg-slate-800 p-4 sm:p-8 rounded-lg shadow-lg">
          <h2 className="text-2xl sm:text-3xl font-bold mb-6 text-white">Edit Sales Transaction</h2>
          {error && <p className="text-red-400 mb-4">{error}</p>}
          <form onSubmit={handleSubmit} className="space-y-6">
            <div className="grid grid-cols-1 md:grid-cols-12 gap-6">

            {/* Date */}
            <div className="flex flex-col col-span-3">
              <Label
                htmlFor="date"
                className="text-lg font-medium text-white mb-2"
                >
                Date
              </Label>
              <Input
                type="date"
                id="date"
                name="date"
                value={formData.date}
                onChange={handleChange}
                className="w-full bg-slate-700 border-slate-600 text-white focus:ring-purple-500 focus:border-purple-500"
                required
              />
            </div>
            {/* Bill No */}
            <div className="flex flex-col col-span-3">
              <Label
                htmlFor="bill_no"
                className="text-lg font-medium text-white mb-2"
                >
                Bill No.
              </Label>
              <Input
                type="text"
                id="bill_no"
                name="bill_no"
                value={formData.bill_no}
                onChange={handleChange}
                className="w-full bg-slate-700 border-slate-600 text-white focus:ring-purple-500 focus:border-purple-500"
                required
                />
            </div>
            {/* Phone */}
            <div className="flex flex-col col-span-6">
              <Label
                htmlFor="phone_number"
                className="text-lg font-medium flex justify-between text-white mb-2"
                >
                <span>Customer's Phone number</span>
                {customerTotal && (
                  <span className="text-green-400">{customerTotal}</span>
                )}
              </Label>
              <div className="flex">
                <Input
                  type="text"
                  id="phone_number"
                  name="phone_number"
                  value={formData.phone_number}
                  onChange={handleChange}
                  className="w-full bg-slate-700 border-slate-600 text-white focus:ring-purple-500 focus:border-purple-500"
                  />
                {/* <Dialog>
                  <DialogTrigger asChild>
                    <Button type="button" className="ml-2">Check</Button>
                  </DialogTrigger>
                  <DialogContent className="bg-slate-800 text-white">
                    <DialogHeader>
                      <DialogTitle>Are you sure?</DialogTitle>
                      <DialogDescription className="py-5">
                        This action will create a new customer if they don't
                        exist.
                        <div className="text-right">
                          <DialogClose>
                            <Button
                              className="mt-6 hover:scale-110"
                              type="button"
                              onClick={(e) =>
                                handleCheck(e, formData.phone_number)
                              }
                              >
                              Check
                            </Button>
                          </DialogClose>
                        </div>
                      </DialogDescription>
                    </DialogHeader>
                  </DialogContent>
                </Dialog> */}
              </div>
            </div>
            {/* Remark */}
            <div className="flex flex-col col-span-12">
              <Label
                htmlFor="remark"
                className="text-lg font-medium text-lime-300 mb-2"
                >
                Remark
              </Label>
              <Input
                type="text"
                id="remark"
                name="remark"
                value={formData.remark}
                onChange={handleChange}
                className="w-full bg-slate-700 border-slate-600 text-lime-200 placeholder:text-lime-200/40 focus:ring-lime-500 focus:border-lime-500"
                />
            </div>
            {/* end header grid */}
            </div>
            {/* Sales items */}
            <h3 className="text-xl font-semibold mb-2 text-white">Sales</h3>
            {formData.sales.map((sale, index) => (
              <div
              key={index}
              className="bg-slate-700 text-white p-4 rounded-md shadow mb-4"
              >
                <div className="flex justify-between">
                  <h3 className="text-lg font-semibold mb-4 text-white">Sale {index + 1}</h3>
                  <Button
                    type="button"
                    className="bg-blue-500 hover:bg-blue-600"
                    disabled={sale.returned}
                    onClick={() => handleReturnClick(sale)}
                  >
                    Return
                  </Button>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  {/* Product */}
                  <div className="flex flex-col">
                    <Label
                      htmlFor={`product-${index}`}
                      className="text-sm font-medium text-white mb-2"
                    >
                      Product
                    </Label>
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
                          disabled={sale.returned}
                          className="w-full justify-between bg-slate-600 border-slate-500 text-white hover:bg-slate-500"
                        >
                          {sale.product
                            ? products.find(
                                (p) => p.id.toString() === sale.product
                              )?.name
                            : "Select a product..."}
                          <ChevronsUpDown className="ml-2 h-4 w-4 shrink-0 opacity-50" />
                        </Button>
                      </PopoverTrigger>
                      <PopoverContent className="w-full p-0 bg-slate-700 border-slate-600">
                        <Command className="bg-slate-700 border-slate-600">
                          <CommandInput
                            placeholder="Search product..."
                            className="bg-slate-700 text-white"
                          />
                          <CommandList>
                            <CommandEmpty>No product found.</CommandEmpty>
                            <CommandGroup>
                              {products.map((product) => (
                                <CommandItem
                                  key={product.id}
                                  onSelect={() =>
                                    handleProductChange(index, product.id.toString())
                                  }
                                  className="text-white hover:bg-slate-600"
                                >
                                  <Check
                                    className={cn(
                                      "mr-2 h-4 w-4",
                                      sale.product === product.id.toString()
                                        ? "opacity-100"
                                        : "opacity-0"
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
                                <PlusCircle className="mr-2 h-4 w-4" />
                                Add a new product
                              </CommandItem>
                            </CommandGroup>
                          </CommandList>
                        </Command>
                      </PopoverContent>
                    </Popover>
                  </div>
                  {/* Unit Price */}
                  <div className="flex flex-col">
                    <Label
                      htmlFor={`unit_price-${index}`}
                      className="text-sm font-medium text-white mb-2"
                    >
                      Unit Price
                    </Label>
                    <Input
                      type="number"
                      id={`unit_price-${index}`}
                      name="unit_price"
                      value={sale.unit_price}
                      onChange={(e) => handleSaleChange(index, e)}
                      disabled={sale.returned}
                      className="bg-slate-600 border-slate-500 text-white"
                      placeholder="Price"
                      required
                    />
                  </div>
                  {/* Quantity */}
                  <div className="flex flex-col">
                    <Label
                      htmlFor={`quantity-${index}`}
                      className="text-sm font-medium text-white mb-2"
                    >
                      Qty
                    </Label>
                    <Input
                      type="number"
                      id={`quantity-${index}`}
                      name="quantity"
                      value={sale.quantity}
                      onChange={(e) => handleSaleChange(index, e)}
                      disabled={sale.returned}
                      className="bg-slate-600 border-slate-500 text-white"
                      placeholder="Qty"
                      required
                    />
                  </div>
                  {/* Subtotal */}
                  <div className="flex flex-col ">
                    <Label className="text-sm font-medium text-white mb-2">
                      Subtotal
                    </Label>
                    <Input
                      type="number"
                      value={sale.line_subtotal}
                      readOnly
                      className="bg-slate-600 border-slate-500 text-white"
                    />
                  </div>
                  <div className="flex flex-col">
                    <Label
                      htmlFor={`discount-${index}`}
                      className="text-sm font-medium text-white mb-2"
                    >
                      Discount
                    </Label>
                    <div className="flex gap-2">
                      <Select 
                        value={sale.discount_type} 
                        onValueChange={(value) => handleDiscountTypeChange(index, value)}
                        disabled={sale.returned}
                      >
                        <SelectTrigger className="w-28 bg-slate-600 border-slate-500 text-white">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent className="bg-slate-800 border-slate-700">
                          <SelectItem value="percent" className="text-white">%</SelectItem>
                          <SelectItem value="amount" className="text-white">Amount</SelectItem>
                        </SelectContent>
                      </Select>
                      <Input
                        type="number"
                        id={`discount-${index}`}
                        name="discount_value"
                        value={sale.discount_value}
                        onChange={(e) => handleSaleChange(index, e)}
                        disabled={sale.returned}
                        className="bg-slate-600 border-slate-500 text-white flex-1"
                        placeholder={sale.discount_type === "percent" ? "%" : "Amount"}
                      />
                    </div>
                  </div>
                  {/* Net Total */}
                  <div className="flex flex-col">
                    <Label className="text-sm font-medium text-white mb-2">
                      Total (Net)
                    </Label>
                    <Input
                      type="number"
                      value={sale.total_price}
                      readOnly
                      className="bg-slate-600 border-slate-500 text-white"
                    />
                  </div>
                </div>
                {/* Remove sale */}
                {formData.sales.length > 1 && !sale.returned && (
                  <Button
                    type="button"
                    variant="destructive"
                    size="sm"
                    className="mt-4 bg-red-600 hover:bg-red-700 text-white"
                    onClick={() => handleRemoveSale(index)}
                  >
                    <Trash2 className="w-4 h-4 mr-2" />
                    Remove Sale
                  </Button>
                )}
              </div>
            ))}
            {/* Totals and discount */}
            <div className="bg-slate-700 text-white p-4 rounded-md shadow mb-4">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="flex flex-col">
                  <Label
                    htmlFor="subtotal"
                    className="text-sm font-medium mb-2"
                  >
                    Subtotal
                  </Label>
                  <Input
                    type="number"
                    id="subtotal"
                    name="subtotal"
                    value={subtotal.toFixed(2)}
                    readOnly
                    className="bg-slate-600 border-slate-500"
                  />
                </div>
                <div className="flex flex-col">
                  <Label className="text-sm font-medium text-white mb-2">
                    Total Discount (Amt)
                  </Label>
                  <Input
                    type="number"
                    value={totalDiscount.toFixed(2)}
                    readOnly
                    className="bg-slate-600 border-slate-500 text-white"
                  />
                </div>
                <div className={`grid grid-cols-1 gap-4 md:col-span-2 ${formData.method === "credit" ? "md:grid-cols-2" : "md:grid-cols-3"}`}>

                <div className="flex flex-col">
                  <Label
                    htmlFor="total_amount"
                    className="text-sm font-medium mb-2"
                    >
                    Total Amount
                  </Label>
                  <Input
                    type="number"
                    id="total_amount"
                    name="total_amount"
                    value={totalAmount.toFixed(2)}
                    readOnly
                    className="bg-slate-600 border-slate-500"
                  />
                </div>
                  {formData.method !== "credit" && (
                    <div className="flex flex-col">
                      <Label
                        htmlFor="amount_paid"
                        className="text-sm font-medium text-white mb-2"
                        >
                      Amount Paid
                    </Label>
                    <Input
                      type="number"
                      id="amount_paid"
                      name="amount_paid"
                      value={formData.amount_paid}
                      className="bg-slate-600 border-slate-500 text-white"
                      onChange={(e) =>
                        setFormData({
                          ...formData,
                          amount_paid: e.target.value,
                        })
                      }
                      
                      />
                    </div>
                  )}


        {/* Payment method */}
                <div className="flex flex-col">
                  <Label htmlFor="method" className="text-sm font-medium mb-2">
                    Payment Method
                  </Label>
                  <Select
                    onValueChange={(v) => handlePaymentMethodChange(v)}
                    value={formData.method}
                    required
                    className="bg-slate-600 border-slate-500 p-2 rounded text-white"
                    >
                    <SelectTrigger className="w-full bg-slate-600 border-slate-500">
                      <SelectValue placeholder="Select payment method" />
                    </SelectTrigger>
                    <SelectContent className="bg-slate-800 text-white border-slate-700">
                      <SelectItem value="cash">Cash</SelectItem>
                      <SelectItem value="card">Card</SelectItem>
                      <SelectItem value="online">Online</SelectItem>
                      <SelectItem value="fonepay">Fonepay</SelectItem>
                      <SelectItem value="mixed">Mixed</SelectItem>
                      <SelectItem value="credit">Credit</SelectItem>
                    </SelectContent>
                  </Select>
                  {formData.method === "mixed" && (
                    <div className="mt-2">
                      <Button
                        type="button"
                        variant="outline"
                        className="h-8 px-2 bg-slate-700 border-slate-500 text-white"
                        onClick={openMixedDialogPrefilled}
                      >
                        Edit split
                      </Button>
                    </div>
                  )}
                </div>

                <div className="rounded-md border border-slate-700 bg-slate-800 p-4 space-y-4 md:col-span-2">
                  <div className="flex items-center gap-3">
                    <Checkbox
                      id="is_ncm_pay"
                      checked={!!formData.is_ncm}
                      onCheckedChange={(checked) =>
                        setFormData((prev) => ({
                          ...prev,
                          is_ncm: checked === true,
                          prepaid: checked === true ? prev.prepaid : false,
                          prepaid_target: checked === true ? prev.prepaid_target : "online",
                          delivery_charge: checked === true ? prev.delivery_charge : "",
                          cod_amount: checked === true ? prev.cod_amount : "",
                        }))
                      }
                    />
                    <Label htmlFor="is_ncm_pay" className="text-sm font-medium text-slate-200 cursor-pointer">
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
                          <Label htmlFor="ncm_prepaid" className="text-xs text-slate-300 cursor-pointer">
                            Prepaid
                          </Label>
                        </div>
                        {formData.prepaid && (
                          <div>
                            <Label className="text-xs text-slate-400 mb-1 block">Add prepaid amount to</Label>
                            <Select
                              value={formData.prepaid_target}
                              onValueChange={(value) =>
                                setFormData((prev) => ({ ...prev, prepaid_target: value }))
                              }
                            >
                              <SelectTrigger className="w-full bg-slate-900 border-slate-700 text-white h-9">
                                <SelectValue placeholder="Select target" />
                              </SelectTrigger>
                              <SelectContent className="bg-slate-800 border-slate-700">
                                <SelectItem value="online" className="text-white">Online Amount</SelectItem>
                                <SelectItem value="fonepay" className="text-white">Fonepay Amount</SelectItem>
                                <SelectItem value="cash" className="text-white">Cash Amount</SelectItem>
                                <SelectItem value="card" className="text-white">Card Amount</SelectItem>
                                <SelectItem value="credit" className="text-white">Credit Amount</SelectItem>
                              </SelectContent>
                            </Select>
                          </div>
                        )}
                      </div>

                      <div className="grid grid-cols-2 gap-3">
                        <div>
                          <Label className="text-xs text-slate-400 mb-1 block">Delivery Charge</Label>
                          <Input
                            type="number"
                            min="0"
                            step="0.01"
                            value={formData.delivery_charge}
                            onChange={(e) =>
                              setFormData((prev) => ({ ...prev, delivery_charge: e.target.value }))
                            }
                            className="bg-slate-900 border-slate-700 text-white"
                            placeholder="0.00"
                          />
                        </div>
                        <div>
                          <Label className="text-xs text-slate-400 mb-1 block">COD Amount</Label>
                          <Input
                            type="number"
                            min="0"
                            step="0.01"
                            value={formData.cod_amount}
                            onChange={(e) =>
                              setFormData((prev) => ({ ...prev, cod_amount: e.target.value }))
                            }
                            className="bg-slate-900 border-slate-700 text-white"
                            placeholder="0.00"
                          />
                        </div>
                      </div>
                      <div className="flex justify-between items-center border-t border-slate-700 pt-3">
                        <span className="text-xs text-slate-400">NCM Total</span>
                        <span className="font-mono text-sm font-semibold text-white">
                          {((parseFloat(formData.cod_amount) || 0)).toFixed(2) - (parseFloat(formData.delivery_charge) || 0)}
                        </span>
                      </div>
                      <div className="flex justify-between items-center border-t border-slate-700 pt-3">
                        <span className="text-xs text-slate-400">Amount Paid</span>
                        <span className="font-mono text-sm font-semibold text-white">
                          {(formData.prepaid ? ((parseFloat(totalAmount) || 0) + (parseFloat(formData.delivery_charge) || 0)) : 0).toFixed(2)}
                        </span>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>
      {formData.method === "credit" && (
                            <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                              <div className="flex flex-col">
                                <Label
                                  htmlFor="debtor"
                                  className="text-sm font-medium text-white mb-2"
                                >
                                  Debtor
                                </Label>
                                <Popover open={openDebtor} onOpenChange={setOpenDebtor}>
                                  <PopoverTrigger asChild>
                                    <Button
                                      variant="outline"
                                      role="combobox"
                                      aria-expanded={openDebtor}
                                      className="w-full justify-between bg-slate-600 border-slate-500 text-white hover:bg-slate-500"
                                    >
                                      {formData?.debtor
                                        ? debtors.find(
                                            (d) => d.id === formData.debtor
                                          )?.name
                                        : "Select a debtor..."}
                                      <ChevronsUpDown className="ml-2 h-4 w-4 shrink-0 opacity-50" />
                                    </Button>
                                  </PopoverTrigger>
                                  <PopoverContent className="w-full p-0 bg-slate-700 border-slate-600">
                                    <Command className="bg-slate-700 border-slate-600">
                                      <CommandInput
                                        placeholder="Search debtor..."
                                        className="bg-slate-700 text-white"
                                      />
                                      <CommandList>
                                        <CommandEmpty>No debtor found.</CommandEmpty>
                                        <CommandGroup>
                                          {debtors.map((debtor) => (
                                            <CommandItem
                                              key={debtor.id}
                                              onSelect={() => {
                                                setFormData({
                                                  ...formData,
                                                  debtor: debtor.id.toString(),
                                                });
                                                setOpenDebtor(false);
                                              }}
                                              className="text-white hover:bg-slate-600"
                                            >
                                              <Check
                                                className={cn(
                                                  "mr-2 h-4 w-4",
                                                  formData.debtor === debtor?.id?.toString()
                                                    ? "opacity-100"
                                                    : "opacity-0"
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
                                            className="text-white hover:bg-slate-600"
                                          >
                                            <PlusCircle className="mr-2 h-4 w-4" />
                                            Add a new debtor
                                          </CommandItem>
                                        </CommandGroup>
                                      </CommandList>
                                    </Command>
                                  </PopoverContent>
                                </Popover>
            
                                
                              </div>
                              <div className="flex flex-col">
                                <Label
                                  htmlFor="amount_paid"
                                  className="text-sm font-medium text-white mb-2"
                                >
                                  Amount Paid
                                </Label>
                                <Input
                                  type="number"
                                  id="amount_paid"
                                  name="amount_paid"
                                  value={formData.amount_paid}
                                  onChange={(e) =>
                                    setFormData({
                                      ...formData,
                                      amount_paid: e.target.value,
                                    })
                                  }
                                  className="bg-slate-700 border-slate-600 text-white focus:ring-purple-500 focus:border-purple-500"
                                  
                                />
                                </div>
                              <div className="flex flex-col">
                                <Label
                                  htmlFor="cashout_date"
                                  className="text-sm font-medium text-white mb-2"
                                >
                                  Credited Amount
                                </Label>
                                <Input
                                  type="number"
                                  id="credited_amount"
                                  name="credited_amount"
                                  value={formData.credited_amount}
                                  className="bg-slate-700 border-slate-600 text-white focus:ring-purple-500 focus:border-purple-500"
                                  required
                                />
                              </div>
                            </div>
          )}
            {/* Add sale & submit */}
            <Button
              type="button"
              onClick={handleAddSale}
              className="w-full bg-purple-600 hover:bg-purple-700 text-white"
            >
              <PlusCircle className="w-4 h-4 mr-2" />
              Add Another Sale
            </Button>
            <Button
              type="submit"
              className="w-full bg-green-600 hover:bg-green-700 text-white"
              disabled={!hasFormChanged() || subLoading || returned}
            >
              Update Sales Transaction
            </Button>
          </form>

          {returned && (
            <p className="text-red-400 mt-4">
              Returned sales cannot be modified or deleted. Please delete the sales return if you want to make changes.
            </p>
          )}
          
          {/* Return & delete actions */}
          <Button
            type="button"
            onClick={handleReturn}
            disabled={returns.length === 0 || subLoading || returned}
            className="w-full bg-green-600 hover:bg-green-700 text-white mt-4"
          >
            Process Returns
          </Button>
          <Dialog>
            <DialogTrigger asChild>
              <Button 
                disabled={subLoading || returned} 
                className="w-full bg-red-600 hover:bg-red-700 text-white mt-4"
              >
                Delete Transaction
              </Button>
            </DialogTrigger>
            <DialogContent className="bg-slate-800 text-white">
              <DialogHeader>
                <DialogTitle>Confirm Delete</DialogTitle>
                <DialogDescription className="text-slate-300">
                  This action cannot be undone. Permanently delete this transaction.
                </DialogDescription>
              </DialogHeader>
              
              <DialogFooter className="flex justify-end space-x-2">
                <DialogClose asChild>
                  <Button variant="outline" className="bg-white text-black">Cancel</Button>
                </DialogClose>
                <Button
                  onClick={handleDelete}
                  className="bg-red-600 hover:bg-red-700 text-white"
                  disabled={subLoading}
                >
                  {subLoading ? "Deleting..." : "Delete Transaction"}
                </Button>
              </DialogFooter>
            </DialogContent>
          </Dialog>
          
        </div>
      </div>
  {/* Mixed Payment Dialog */}
      <Dialog open={showMixedDialog} onOpenChange={setShowMixedDialog}>
        <DialogContent className="sm:max-w-[520px] bg-slate-800 text-white">
          <DialogHeader>
            <DialogTitle>Mixed Payment</DialogTitle>
            <DialogDescription>
              Select methods and enter amounts. The sum must equal the Amount Paid.
            </DialogDescription>
          </DialogHeader>

          <div className="grid gap-4 py-4">
            <div className="flex items-center gap-6">
              <label className="flex items-center gap-2">
                <Checkbox checked={mixedOptions.cash} onCheckedChange={() => handleMixedOptionToggle('cash')} />
                <span>Cash</span>
              </label>
              <label className="flex items-center gap-2">
                <Checkbox checked={mixedOptions.online} onCheckedChange={() => handleMixedOptionToggle('online')} />
                <span>Online</span>
              </label>
              <label className="flex items-center gap-2">
                <Checkbox checked={mixedOptions.card} onCheckedChange={() => handleMixedOptionToggle('card')} />
                <span>Card</span>
              </label>
              <label className="flex items-center gap-2">
                <Checkbox checked={mixedOptions.fonepay} onCheckedChange={() => handleMixedOptionToggle('fonepay')} />
                <span>Fonepay</span>
              </label>
            </div>

            <div className="grid grid-cols-1 gap-3">
              {mixedOptions.cash && (
                <div className="flex flex-col">
                  <Label className="text-white mb-2">Cash Amount</Label>
                  <Input type="number" value={mixedAmounts.cash_amount} onChange={(e) => handleMixedAmountChange('cash_amount', e.target.value)} className="bg-slate-700 text-white" />
                </div>
              )}
              {mixedOptions.online && (
                <div className="flex flex-col">
                  <Label className="text-white mb-2">Online Amount</Label>
                  <Input type="number" value={mixedAmounts.online_amount} onChange={(e) => handleMixedAmountChange('online_amount', e.target.value)} className="bg-slate-700 text-white" />
                </div>
              )}
              {mixedOptions.card && (
                <div className="flex flex-col">
                  <Label className="text-white mb-2">Card Amount</Label>
                  <Input type="number" value={mixedAmounts.card_amount} onChange={(e) => handleMixedAmountChange('card_amount', e.target.value)} className="bg-slate-700 text-white" />
                </div>
              )}
              {mixedOptions.fonepay && (
                <div className="flex flex-col">
                  <Label className="text-white mb-2">Fonepay Amount</Label>
                  <Input type="number" value={mixedAmounts.fonepay_amount} onChange={(e) => handleMixedAmountChange('fonepay_amount', e.target.value)} className="bg-slate-700 text-white" />
                </div>
              )}
            </div>

            {mixedError && <div className="text-red-400">{mixedError}</div>}
          </div>

          <DialogFooter>
            <Button type="button" onClick={cancelMixed} className="bg-slate-600 hover:bg-slate-500 text-white">Cancel</Button>
            <Button type="button" onClick={confirmMixed} className="bg-green-600 hover:bg-green-700 text-white">Confirm</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      {/* New Product Dialog */}
      <NewProductDialog
        open={showNewProductDialog}
        setOpen={setShowNewProductDialog}
        newProductData={newProductData}
        handleNewProductChange={handleNewProductChange}
        handleNewProductBrandChange={handleNewProductBrandChange}
        handleNewProductVendorChange={handleNewProductVendorChange}
        handleAddProduct={handleAddProduct}
        brands={brands}
        openBrand={openBrand}
        setOpenBrand={setOpenBrand}
        branches={branchList}
        userBranch={userBranch}
        vendors={vendors}
      />
      {/* New Brand Dialog */}
      <Dialog open={showNewBrandDialog} onOpenChange={setShowNewBrandDialog}>
        <DialogContent className="sm:max-w-[425px] bg-slate-800 text-white">
          <DialogHeader>
            <DialogTitle>Add New Category</DialogTitle>
            <DialogDescription>Enter category name.</DialogDescription>
          </DialogHeader>
          <div className="grid gap-4 py-4">
            <div className="grid grid-cols-4 items-center gap-4">
              <Label htmlFor="newBrandName" className="text-right">
                Category Name
              </Label>
              <Input
                id="newBrandName"
                value={newBrandName}
                onChange={(e) => setNewBrandName(e.target.value)}
                className="col-span-3 bg-slate-700 border-slate-600 text-white"
                placeholder="Enter brand name"
              />
            </div>
          </div>
          <DialogFooter>
            <Button
              onClick={handleAddBrand}
              className="w-full bg-green-600 hover:bg-green-700 text-white"
            >
              Add Brand
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      {/* New Debtor Dialog */}
      <Dialog open={showNewDebtorDialog} onOpenChange={setShowNewDebtorDialog}>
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
                  setNewDebtorData({ ...newDebtorData, name: e.target.value })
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
                  setNewDebtorData({ ...newDebtorData, due: e.target.value })
                }
                className="col-span-3 bg-slate-700 border-slate-600 text-white"
              />
            </div>
          </div>
          <DialogFooter>
            <Button
              onClick={addNewDebtor}
              className="w-full bg-green-600 hover:bg-green-700 text-white"
            >
              Add Debtor
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Return Quantity Dialog */}
      <Dialog open={returnDialogOpen} onOpenChange={setReturnDialogOpen}>
        <DialogContent className="bg-slate-800 text-white">
          <DialogHeader>
            <DialogTitle>Return Item</DialogTitle>
            <DialogDescription className="text-slate-300">
              Enter the quantity you'd like to return for this item. Maximum
              allowed: {currentReturnSale?.quantity}
            </DialogDescription>
          </DialogHeader>
          <div className="mt-4">
            <Label htmlFor="returnQuantity" className="text-sm mb-1 block">
              Quantity to return
            </Label>
            <Input
              id="returnQuantity"
              type="number"
              value={returnQuantity}
              min="1"
              max={currentReturnSale?.quantity}
              onChange={(e) => setReturnQuantity(e.target.value)}
              className="bg-slate-600 border-slate-500 text-white"
            />
          </div>
          {error && <p className="text-red-400 mt-2">{error}</p>}
          <DialogFooter className="flex justify-end space-x-2 mt-4">
            <Button
              onClick={() => setReturnDialogOpen(false)}
              variant="outline"
              className="text-white bg-gray-600 hover:bg-gray-700 hover:text-white"
            >
              Cancel
            </Button>
            <Button
              onClick={handleReturnConfirm}
              className="bg-green-600 hover:bg-green-700 text-white"
            >
              Confirm Return
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
