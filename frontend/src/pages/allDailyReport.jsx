"use client";

import { useState, useEffect } from "react";
import { format } from "date-fns";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  Printer,
  Download,
  ChevronDown,
  Calendar,
  ArrowLeft,
  CheckCircle,
} from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import useAxios from "@/utils/useAxios";
import { useNavigate, useParams } from "react-router-dom";
import jsPDF from "jspdf";
import "jspdf-autotable";

// The backend income-expense-report endpoint returns: { transactions: [...], net_cash_in_hand }
// Each transaction object may have: id, bill_no, net_amount, description, method, cash_amount, cheque_amount, transfer_amount, type
// We will enrich each transaction with a synthetic date (today) because backend items currently lack an explicit date field.

const AllIncomeExpenseReport = () => {
  const { branchId } = useParams();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [message, setMessage] = useState("");
  const [role, setRole] = useState("");
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [isApproved, setIsApproved] = useState(false);
  const [approveStatus, setApproveStatus] = useState(null);
  // { date, approved, amount, message } for yesterday; only loads for admins
  const [yesterday, setYesterday] = useState(null);
  const [yesterdayOpen, setYesterdayOpen] = useState(false);
  const [yesterdayBusy, setYesterdayBusy] = useState(false);
  const [yesterdayError, setYesterdayError] = useState("");
  const api = useAxios();
  const navigate = useNavigate();
  const methodColor = {
    cash: "text-green-400",
    online: "text-blue-400",
    card: "text-purple-400",
    fonepay: "text-cyan-400",
    mixed: "text-yellow-400",
    credit: "text-amber-400",
    default: "text-slate-200",
  };
  const remarkColor = "text-lime-300 print:text-lime-800";
  const orderStatusColor = {
    pending: "bg-yellow-500/20 text-yellow-300 border-yellow-500/40 print:bg-transparent print:text-yellow-800 print:border-yellow-800",
    prepared: "bg-blue-500/20 text-blue-300 border-blue-500/40 print:bg-transparent print:text-blue-800 print:border-blue-800",
    dispatched: "bg-purple-500/20 text-purple-300 border-purple-500/40 print:bg-transparent print:text-purple-800 print:border-purple-800",
    completed: "bg-green-500/20 text-green-300 border-green-500/40 print:bg-transparent print:text-green-800 print:border-green-800",
    canceled: "bg-slate-500/20 text-slate-300 border-slate-500/40 print:bg-transparent print:text-slate-700 print:border-slate-700",
    default: "bg-slate-500/20 text-slate-300 border-slate-500/40 print:bg-transparent print:text-slate-700 print:border-slate-700",
  };
  const orderStatusTextColor = {
    pending: "text-yellow-300 print:text-yellow-800",
    prepared: "text-blue-300 print:text-blue-800",
    dispatched: "text-purple-300 print:text-purple-800",
    completed: "text-green-300 print:text-green-800",
    canceled: "text-slate-400 print:text-slate-700",
    default: "text-white print:text-black",
  };
  const getOrderStatusColor = (status) =>
    orderStatusColor[String(status || "").toLowerCase()] ?? orderStatusColor.default;
  const getOrderStatusTextColor = (status) =>
    orderStatusTextColor[String(status || "").toLowerCase()] ?? orderStatusTextColor.default;
  const getTransactionColor = (t) =>
    t.type === "Expense"
      ? "text-red-400 print:text-red-700"
      : t.type === "Withdrawal"
        ? "text-yellow-400 print:text-yellow-800"
        : t.type === "Order"
          ? getOrderStatusTextColor(t.status)
          : (methodColor[t.method] ?? methodColor.default);
  const withRemark = (t) =>
    t.remark ? `${t.description || ""}\nRemarks: ${t.remark}`.trim() : t.description || "";

  useEffect(() => {
    fetchIncomeExpenseData();
    fetchRole();
    checkApprovalStatus();
  }, []);

  const fetchRole = async () => {
    try {
      const r = await api.get("enterprise/role/");
      setRole(r.data);
      if (r.data === "Admin") fetchYesterday();
    } catch (e) {
      // silently fail; button will not render
    }
  };

  const fetchIncomeExpenseData = async (params = {}) => {
    setLoading(true);
    try {
      const queryString = new URLSearchParams(params).toString();
      const response = await api.get(
        `alltransaction/income-expense-report/branch/${branchId}/?${queryString}`,
      );
      const transactions = response.data.transactions || [];
      setMessage(response.data.message || "");
      let cash = response.data.total_cash_income;
      let card = response.data.total_card_income;
      let online = response.data.total_online_income;
      let fonepay = response.data.total_fonepay_income || 0;
      let cash_expense = response.data.total_cash_expense;
      let card_expense = response.data.total_card_expense;
      let online_expense = response.data.total_online_expense;
      // Summaries
      // let cash = 0, cheque = 0, transfer = 0, net = 0
      // transactions.forEach(t => {
      // 	const amt = t.net_amount || 0
      // 	net += amt
      // 	// if (t.method === 'cash') cash += amt
      // 	// if (t.method === 'cheque') cheque += amt
      // 	// if (t.method === 'transfer') transfer += amt
      // 	// explicit fields
      // 	// cash += t.cash_amount || 0
      // 	// cheque += t.cheque_amount || 0
      // 	// transfer += t.transfer_amount || 0
      // })
//
        console.log("HERE RESPONSE", response.data.net_cash_in_hand)
      setData({
        transactions,
        net_cash_in_hand: response.data.net_cash_in_hand || 0,
        previous_closing_cash: response.data.previous_closing_cash || 0,
        totals: {
          cash,
          card,
          online,
          fonepay,
          cash_expense,
          card_expense,
          online_expense,
          count: transactions.length,
        },
        total_income: response.data.total_income || 0,
        total_expense: response.data.total_expense || 0,
        total_withdrawal: response.data.total_withdrawal || 0,
      });
console.log(data);

    } catch (err) {
      setError("Failed to fetch income-expense report");
    } finally {
      setLoading(false);
    }
  };
  const handleDateFilter = (e) => {
    e.preventDefault();
    const params = {};
    if (startDate) params.start_date = startDate;
    if (endDate) params.end_date = endDate;
    fetchIncomeExpenseData(params);
  };

  const handlePrint = () => window.print();

  const checkApprovalStatus = async () => {
    try {
      const response = await api.get("alltransaction/closing-cash/", {
        params: { branch: branchId }
      });
      // If closing cash exists for today, isApproved = true (disable approval button)
      // If no closing cash yet, isApproved = false (enable approval button)
      setIsApproved(response.data && response.data.length > 0);
    } catch (e) {
      setIsApproved(false);
    }
  };

  const handleApprove = async () => {
    if (!data) return;
    setApproveStatus("Saving...");
    try {
      await api.post("alltransaction/closing-cash/", {
        branch: parseInt(branchId, 10),
        amount: data.net_cash_in_hand,
        date: format(new Date(), "yyyy-MM-dd"),
      });
      setIsApproved(true);
      setApproveStatus("Approved");
      fetchIncomeExpenseData();
    } catch (e) {
      setApproveStatus("Failed");
    }
    setConfirmOpen(false);
    setTimeout(() => setApproveStatus(null), 4000);
  };

  const fetchYesterday = async () => {
    const response = await api
      .get(`alltransaction/closing-cash/yesterday/branch/${branchId}/`)
      .catch(() => null);
    setYesterday(response?.data ?? null);
    return response?.data ?? null;
  };

  const openYesterdayDialog = async () => {
    setYesterdayError("");
    setYesterdayBusy(true);
    // Refresh first so the dialog shows the amount that will be saved
    const latest = await fetchYesterday();
    setYesterdayBusy(false);
    if (!latest) {
      setYesterdayError("Could not load yesterday's closing cash. Try again.");
    } else if (!latest.approved) {
      setYesterdayOpen(true);
    }
  };

  const handleApproveYesterday = async () => {
    setYesterdayError("");
    setYesterdayBusy(true);
    try {
      await api.post(
        `alltransaction/closing-cash/yesterday/branch/${branchId}/`,
      );
      setYesterdayOpen(false);
      fetchYesterday();
      fetchIncomeExpenseData();
    } catch (e) {
      setYesterdayError(
        e.response?.data?.detail || "Failed to approve yesterday. Try again.",
      );
    } finally {
      setYesterdayBusy(false);
    }
  };

  const handleDownloadCSV = () => {
    if (!data || !data.transactions.length) return;
    let csv = "Date,Bill No,Type,Status,Method,Description,Net Amount\n";
    data.transactions.forEach((t) => {
      csv += `${t.date},${t.bill_no || ""},${t.type || ""},${t.type === "Order" ? t.status || "" : ""},${t.method || ""},"${withRemark(t).replace(/\n/g, " ")}",${t.net_amount || 0}\n`;
    });
    csv += `\nCash Total,,${data.totals.cash}\nCheque Total,,${data.totals.cheque}\nTransfer Total,,${data.totals.transfer}\nNet Total,,${data.totals.net}\nNet Cash In Hand,,${data.net_cash_in_hand}\nCount,,${data.totals.count}\n`;
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "Income-Expense_Report.csv";
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  };

  const handleDownloadPDF = () => {
    if (!data || !data.transactions.length) return;
    const doc = new jsPDF();
    doc.text("Income-Expense Report", 14, 10);
    const headers = [["Date", "Bill", "Type", "Status", "Method", "Description", "Net"]];
    const body = data.transactions.map((t) => [
      t.date,
      t.bill_no || "",
      t.type || "",
      t.type === "Order" ? t.status || "" : "",
      t.method || "",
      (t.description || "").replace(/\n/g, " ") + (t.remark ? ` Remarks: ${t.remark}` : ""),
      t.net_amount || 0,
    ]);
    body.push(["", "", "", "", "", "Cash Total", data.totals.cash]);
    body.push(["", "", "", "", "", "Cheque Total", data.totals.cheque]);
    body.push(["", "", "", "", "", "Transfer Total", data.totals.transfer]);
    body.push(["", "", "", "", "", "Net Total", data.totals.net]);
    body.push(["", "", "", "", "", "Net Cash In Hand", data.net_cash_in_hand]);
    body.push(["", "", "", "", "", "Transactions", data.totals.count]);
    doc.autoTable({ head: headers, body, startY: 20 });
    doc.save("Income-Expense_Report.pdf");
  };

  if (loading)
    return (
      <div className="flex items-center justify-center h-screen bg-gradient-to-br from-slate-900 to-slate-800 text-white">
        Loading...
      </div>
    );
  if (error)
    return (
      <div className="flex items-center justify-center h-screen bg-gradient-to-br from-slate-900 to-slate-800 text-red-500">
        {error}
      </div>
    );
  if (!data) return null;

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-900 to-slate-800 p-3 sm:p-4 lg:px-8 print:bg-white print:p-0">
      <Button
        onClick={() => navigate("/")}
        variant="outline"
        className="w-full lg:w-auto px-5 mb-4 text-black border-white print:hidden hover:bg-gray-700 hover:text-white"
      >
        <ArrowLeft className="mr-2 h-4 w-3" /> Back to Dashboard
      </Button>
      <Card className="bg-gradient-to-b from-slate-800 to-slate-900 border-none shadow-lg print:shadow-none print:bg-white">
        <CardHeader className="border-b border-slate-700 print:border-gray-200 relative">
          <CardTitle className="text-2xl lg:text-3xl font-bold text-white print:text-black">
            Income-Expense Report
          </CardTitle>
          <p className="text-sm text-gray-400 print:text-gray-600">
            {format(new Date(), "MMMM d, yyyy")}
          </p>
          {/* Approve Button (Admin only) */}
          {role === "Admin" && (
            <div className=" flex items-center space-x-2 print:hidden">
              <Button
                onClick={() => setConfirmOpen(true)}
                disabled={isApproved}
                variant="outline"
                className={`${
                  isApproved
                    ? "bg-red-600 hover:bg-red-700"
                    : "bg-green-600 hover:bg-green-700"
                } text-white border-none disabled:opacity-50`}
              >
                <CheckCircle className="mr-2 h-4 w-4" />{" "}
                {approveStatus ? approveStatus : isApproved ? "Approved" : "Approve"}
              </Button>
              <Button
                onClick={openYesterdayDialog}
                disabled={yesterdayBusy || yesterday?.approved}
                variant="outline"
                className={`${
                  yesterday?.approved
                    ? "bg-red-600 hover:bg-red-700"
                    : "bg-amber-600 hover:bg-amber-700"
                } text-white border-none disabled:opacity-50`}
              >
                <CheckCircle className="mr-2 h-4 w-4" />{" "}
                {yesterday?.approved ? "Yesterday Approved" : "Approve Yesterday"}
              </Button>
              {yesterdayError && !yesterdayOpen && (
                <span className="text-sm text-red-400">{yesterdayError}</span>
              )}
            </div>
          )}
          {message && (
            <p className="mt-2 text-sm text-yellow-400 print:text-yellow-600">
              {message}
            </p>
          )}
        </CardHeader>
        <CardContent className="pt-4 sm:pt-6">
          <div className="mb-6 space-y-3 sm:space-y-4 lg:space-y-0 lg:flex lg:flex-wrap lg:items-center lg:gap-4 print:hidden">
            <form
              onSubmit={handleDateFilter}
              className="flex flex-col lg:flex-row space-y-4 lg:space-y-0 lg:space-x-4"
            >
              <div className="flex items-center space-x-2">
                <Label
                  htmlFor="startDate"
                  className="text-white whitespace-nowrap"
                >
                  Start:
                </Label>
                <Input
                  type="date"
                  id="startDate"
                  value={startDate}
                  onChange={(e) => setStartDate(e.target.value)}
                  className="bg-slate-700 text-white border-gray-600 focus:border-purple-500 focus:ring-purple-500"
                />
              </div>
              <div className="flex items-center space-x-2">
                <Label
                  htmlFor="endDate"
                  className="text-white whitespace-nowrap"
                >
                  End:
                </Label>
                <Input
                  type="date"
                  id="endDate"
                  value={endDate}
                  onChange={(e) => setEndDate(e.target.value)}
                  className="bg-slate-700 text-white border-gray-600 focus:border-purple-500 focus:ring-purple-500"
                />
              </div>
              <Button
                type="submit"
                className="w-full lg:w-auto bg-purple-600 hover:bg-purple-700 text-white"
              >
                <Calendar className="w-4 h-4 mr-2" /> Filter
              </Button>
            </form>
            <div className="flex space-x-2">
              <Button
                onClick={handlePrint}
                className="bg-blue-500 hover:bg-blue-600 text-white"
              >
                <Printer className="mr-2 h-4 w-4" /> Print
              </Button>
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button
                    variant="outline"
                    className="bg-green-500 hover:bg-green-600 text-white"
                  >
                    <Download className="mr-2 h-4 w-4" /> Download{" "}
                    <ChevronDown className="ml-2 h-4 w-4" />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent>
                  <DropdownMenuItem onClick={handleDownloadPDF}>
                    Download as PDF
                  </DropdownMenuItem>
                  <DropdownMenuItem onClick={handleDownloadCSV}>
                    Download as CSV
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          </div>
          <div className="overflow-x-auto rounded-md border border-slate-700 print:border-gray-300">
            <Table className="min-w-[740px]">
              <TableHeader>
                <TableRow>
                  <TableHead className="w-[120px] text-white print:text-black">
                    Date
                  </TableHead>
                  <TableHead className="text-white print:text-black">
                    Bill No
                  </TableHead>
                  <TableHead className="text-white print:text-black">
                    Type
                  </TableHead>
                  <TableHead className="text-white print:text-black">
                    Status
                  </TableHead>
                  <TableHead className="text-white print:text-black">
                    Method
                  </TableHead>
                  <TableHead className="text-white print:text-black">
                    Description
                  </TableHead>
                  <TableHead className="text-right text-white print:text-black">
                    Net Amount
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {data.transactions.map((t, i) => (
                  <TableRow
                    key={i}
                    onClick={() =>
                      navigate(
                        t.type === "Sale"
                          ? `/sales/branch/${branchId}/editform/${t.id}`
                          : t.type === "Order"
                            ? `/orders/branch/${branchId}/editform/${t.id}`
                            : t.type === "Withdrawal"
                              ? `/withdrawals/branch/${branchId}/edit/${t.id}`
                              : `/expenses/branch/${branchId}/edit/${t.id}`,
                      )
                    }
                    className="cursor-pointer hover:bg-slate-700 print:hover:bg-transparent"
                  >
                    <TableCell className="font-medium text-white print:text-black">
                      {t.date}
                    </TableCell>
                    <TableCell className="text-white print:text-black">
                      {t.bill_no}
                    </TableCell>
                    <TableCell className={getTransactionColor(t)}>
                      {t.type || "N/A"}
                    </TableCell>
                    <TableCell>
                      {t.type === "Order" ? (
                        <span
                          className={`inline-flex rounded-full border px-2 py-0.5 text-xs font-semibold capitalize ${getOrderStatusColor(t.status)}`}
                        >
                          {t.status || "pending"}
                        </span>
                      ) : (
                        <span className="text-slate-400 print:text-slate-700">—</span>
                      )}
                    </TableCell>
                    <TableCell className={getTransactionColor(t)}>
                      {t.method}
                    </TableCell>
                    <TableCell className="text-white print:text-black whitespace-pre-wrap">
                      {t.description}
                      {t.remark ? (
                        <div className={remarkColor}>Remarks: {t.remark}</div>
                      ) : null}
                    </TableCell>
                    <TableCell className={`text-right font-semibold ${getTransactionColor(t)}`}>
                      {(t.net_amount || 0).toLocaleString("en-US", {
                        style: "currency",
                        currency: "NPR",
                      })}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
          <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:flex lg:justify-between">
            <div className="w-full sm:w-80 bg-slate-800 p-4 rounded-lg print:bg-gray-100">
              <div className="flex justify-between mb-2 pt-2">
                <span className="font-semibold text-lg text-green-500 print:text-black">
                  Total Income:
                </span>
                <span className="text-green-500 font-bold text-lg print:text-black">
                  {data.total_income.toLocaleString("en-US", {
                    style: "currency",
                    currency: "NPR",
                  })}
                </span>
				
              </div>
			  <div className="flex justify-between mb-2">
                <span className="font-semibold text-white print:text-black">
                  Cash Income :
                </span>
                <span className="text-white print:text-black">
                  {data.totals.cash.toLocaleString("en-US", {
                    style: "currency",
                    currency: "NPR",
                  })}
                </span>
              </div>
			  <div className="flex justify-between mb-2">
                <span className="font-semibold text-white print:text-black">
                  Online Income:
                </span>
                <span className="text-white print:text-black">
                  {data.totals.online.toLocaleString("en-US", {
                    style: "currency",
                    currency: "NPR",
                  })}
                </span>
              </div>
              <div className="flex justify-between mb-2">
                <span className="font-semibold text-white print:text-black">
                  Fonepay Income:
                </span>
                <span className="text-white print:text-black">
                  {data.totals.fonepay.toLocaleString("en-US", {
                    style: "currency",
                    currency: "NPR",
                  })}
                </span>
              </div>
              {/* <div className="flex justify-between mb-2"><span className="font-semibold text-white print:text-black">Total Online Expense:</span><span className="text-white print:text-black">{data.totals.online_expense.toLocaleString('en-US',{style:'currency',currency:'NPR'})}</span></div> */}
              <div className="flex justify-between mb-2">
                <span className="font-semibold text-white print:text-black">
                  Card Income:
                </span>
                <span className="text-white print:text-black">
                  {data.totals.card.toLocaleString("en-US", {
                    style: "currency",
                    currency: "NPR",
                  })}
                </span>
              </div>
              <div className="flex justify-between mb-2">
                <span className="font-semibold font-bold text-lg text-red-500 print:text-black">
                  Total Expense:
                </span>
                <span className="text-red-500 font-bold text-lg print:text-black">
                  {data.total_expense.toLocaleString("en-US", {
                    style: "currency",
                    currency: "NPR",
                  })}
                </span>
              </div>
			  <div className="flex justify-between mb-2">
                <span className="font-semibold text-blue-500 text-lg print:text-black">
                  Total Withdrawal:
                </span>
                <span className="text-blue-500 font-semibold text-lg print:text-black">
                  {data.total_withdrawal.toLocaleString("en-US", {
                    style: "currency",
                    currency: "NPR",
                  })}
                </span>
              </div>
              
            </div>
            <div className="w-full sm:w-80 bg-slate-800 p-4 rounded-lg print:bg-gray-100">
              {/* <div className="flex justify-between mb-2"><span className="font-semibold text-white print:text-black">Transactions:</span><span className="text-white print:text-black">{data.totals.count}</span></div> */}
              <div className="flex justify-between mb-2 border-t border-slate-600 pt-2">
                <span className="font-semibold text-yellow-500 print:text-black">
                  Last Closing Cash:
                </span>
                <span className="text-yellow-500 print:text-black">
                  {data.previous_closing_cash?.toLocaleString("en-US", {
                    style: "currency",
                    currency: "NPR",
                  })}
                </span>
              </div>
              {/* <div className="flex justify-between mb-2"><span className="font-semibold text-white print:text-black">Net Total:</span><span className="text-white print:text-black">{data.totals.net.toLocaleString('en-US',{style:'currency',currency:'NPR'})}</span></div> */}
              <div className="flex justify-between mb-2 border-t border-slate-600 pt-2"></div>
              <div className="flex justify-between mb-2">
                <span className="font-semibold text-green-500 print:text-black">
                  Cash Income :
                </span>
                <span className="text-green-500 print:text-black">
                  {data.totals.cash.toLocaleString("en-US", {
                    style: "currency",
                    currency: "NPR",
                  })}
                </span>
              </div>
              <div className="flex justify-between mb-2">
                <span className="font-semibold text-red-500 print:text-black">
                  Cash Expense:
                </span>
                <span className="text-red-500 print:text-black">
                  {data.totals.cash_expense.toLocaleString("en-US", {
                    style: "currency",
                    currency: "NPR",
                  })}
                </span>
              </div>
              <div className="flex justify-between mb-2 border-t border-slate-600 pt-2">
                <span className="font-semibold text-yellow-500 print:text-black">
                  Net Cash In Hand:
                </span>
                <span className="text-yellow-500 font-bold print:text-black">
                  {data.net_cash_in_hand.toLocaleString("en-US", {
                    style: "currency",
                    currency: "NPR",
                  })}
                </span>
              </div>

              <div className="flex justify-between mb-2 border-t border-slate-600 pt-2"></div>
             
              {/* <div className="flex justify-between mb-2"><span className="font-semibold text-white print:text-black">Total Card Expense:</span><span className="text-white print:text-black">{data.totals.card_expense.toLocaleString('en-US',{style:'currency',currency:'NPR'})}</span></div> */}
              
              
            </div>
          </div>

          <div className="mt-8 text-center text-sm text-gray-400 print:text-gray-600">
            <p>
              This report is auto-generated and does not require a signature.
            </p>
          </div>
        </CardContent>
      </Card>

      {/* Confirmation Dialog */}
      <Dialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Confirm Closing Cash</DialogTitle>
            <DialogDescription>
              Are you sure you want to verify and store today's closing cash of{" "}
              {data?.net_cash_in_hand?.toLocaleString("en-US", {
                style: "currency",
                currency: "NPR",
              })}
              ? This action records the amount for today.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="flex justify-end space-x-3">
            <Button
              variant="outline"
              onClick={() => setConfirmOpen(false)}
              className="border-slate-600 text-black hover:bg-slate-700"
            >
              Cancel
            </Button>
            <Button
              onClick={handleApprove}
              className="bg-emerald-600 hover:bg-emerald-700 text-white"
            >
              Confirm
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Yesterday Confirmation Dialog */}
      <Dialog open={yesterdayOpen} onOpenChange={setYesterdayOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Approve Yesterday&apos;s Closing Cash</DialogTitle>
            <DialogDescription>
              Store{" "}
              {yesterday?.amount?.toLocaleString("en-US", {
                style: "currency",
                currency: "NPR",
              })}{" "}
              as the closing cash for {yesterday?.date}? Today&apos;s transactions are
              not included.
            </DialogDescription>
          </DialogHeader>
          {yesterday?.message && (
            <p className="text-sm text-amber-600">{yesterday.message}</p>
          )}
          {yesterdayError && (
            <p className="text-sm text-red-600">{yesterdayError}</p>
          )}
          <DialogFooter className="flex justify-end space-x-3">
            <Button
              variant="outline"
              onClick={() => setYesterdayOpen(false)}
              className="border-slate-600 text-black hover:bg-slate-700"
            >
              Cancel
            </Button>
            <Button
              onClick={handleApproveYesterday}
              disabled={yesterdayBusy}
              className="bg-emerald-600 hover:bg-emerald-700 text-white"
            >
              {yesterdayBusy ? "Saving..." : "Confirm"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
};

export default AllIncomeExpenseReport;
