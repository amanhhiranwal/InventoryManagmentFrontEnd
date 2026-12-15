"use client";

/* Vendors > Add Vendor > Add From Excel. The sheet's headers are the form's
 * labels; each row is saved as a draft vendor, checked by the same rules as
 * the form. Needs vendor.manage; the server checks it again. */

import ExcelImportModal, { type ImportConfig, type ImportOutcome } from "@/components/crm/ExcelImportModal";

import { importVendorsApi } from "../api/procurement.api";

/* Headers are compared ignoring case, spaces and punctuation. */
const ALIASES: Record<string, string[]> = {
  name: ["vendorname", "name", "vendor", "companyname", "company", "legalname"],
  vendor_type: ["vendortype", "type"],
  constitution: ["constitution"],
  trade_name: ["tradename"],
  established_on: ["yearofestablishment", "establishedon", "dateofestablishment", "established"],
  registration_type: ["registration", "registrationtype", "gstregistration"],
  website: ["organizationwebsite", "website"],
  contact_person: ["fullname", "contactperson", "contactname", "contact"],
  designation: ["designation", "title"],
  mobile: ["mobilenumber", "mobile", "phone", "phonenumber", "contactnumber"],
  email: ["emailaddress", "email", "emailid"],
  address: ["streetaddress", "address"],
  city: ["city"],
  state: ["stateprovince", "state"],
  country: ["country"],
  pin_code: ["pinzipcode", "pincode", "pin", "zipcode", "zip", "postalcode"],
  gstin: ["gstin", "gstnumber", "gst"],
  pan: ["pan", "pannumber"],
  account_holder: ["beneficiaryaccountname", "accountholder", "accountholdername", "beneficiaryname"],
  bank_name: ["bankname"],
  branch: ["branchname", "branch"],
  account_number: ["accountnumber", "accountno"],
  account_type: ["accounttype"],
  ifsc: ["ifsccode", "ifsc"],
  bank_pin: ["bankpinzipcode", "bankpincode", "bankpin"],
  cheque_number: ["cancelledcheque", "cancelledchequenumber", "chequenumber", "chequeno"],
};

const SAMPLE_HEADERS = [
  "Vendor Name", "Vendor Type", "Constitution", "Trade Name", "Year of establishment", "Registration",
  "Organization Website", "Full Name", "Designation", "Mobile Number", "Email Address", "Street Address", "City",
  "State / Province", "Country", "PIN / ZIP Code", "GSTIN", "PAN", "Beneficiary Account Name", "Bank Name",
  "Branch Name", "Account Number", "Account Type", "IFSC Code", "Bank PIN / ZIP Code", "Cancelled Cheque",
];

const SAMPLE_ROW = [
  "Acme Cables Pvt Ltd", "Manufacturer", "Pvt Ltd", "Acme Cables", "2014-04-01", "Registered",
  "www.acmecables.example", "Rahul Verma", "Sales Head", "9876543210", "rahul@acmecables.example", "Plot 14, Sector 63",
  "Noida", "Uttar Pradesh", "India", "201301", "", "", "Acme Cables Pvt Ltd", "HDFC Bank",
  "Fort", "123456789012", "Current", "HDFC0000060", "400001", "004512",
];

const CONFIG: ImportConfig = {
  title: "Add Vendors From Excel",
  noun: "vendor",
  aliases: ALIASES,
  anyOf: ["name"],
  missingColumnHint: "No Vendor Name column was found. Download the sample file to see the expected headers.",
  sample: { file: "sample-vendors-import.xlsx", sheet: "Vendors", headers: SAMPLE_HEADERS, row: SAMPLE_ROW },
  hint: "Vendors are added as drafts, with Indian mobile numbers. Keep the Account Number and Cancelled Cheque columns as text, so Excel does not shorten them. A name or GSTIN already on record is skipped.",
  preview: [
    { label: "Vendor Name", value: (row) => row.name },
    { label: "Type", value: (row) => row.vendor_type },
    { label: "Contact", value: (row) => row.contact_person },
    { label: "Email", value: (row) => row.email },
    { label: "Mobile", value: (row) => row.mobile },
    { label: "City", value: (row) => row.city },
  ],
  send: (rows): Promise<ImportOutcome> => importVendorsApi(rows),
};

export default function VendorImportModal({ onClose, onImported }: { onClose: () => void; onImported: () => void }) {
  return <ExcelImportModal config={CONFIG} onClose={onClose} onImported={onImported} />;
}
