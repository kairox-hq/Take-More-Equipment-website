export type CustomerForm = {
  full_name: string;
  phone: string;
  email: string;
  business_name: string;
  vat_number: string;
  business_registration_number: string;
  billing_address: string;
};

export const emptyCustomer: CustomerForm = {
  full_name: "",
  phone: "",
  email: "",
  business_name: "",
  vat_number: "",
  business_registration_number: "",
  billing_address: "",
};

type CustomerDetails = { [K in keyof CustomerForm]: string | null };

export function customerForm(details: CustomerDetails): CustomerForm {
  return {
    full_name: details.full_name ?? "",
    phone: details.phone ?? "",
    email: details.email ?? "",
    business_name: details.business_name ?? "",
    vat_number: details.vat_number ?? "",
    business_registration_number: details.business_registration_number ?? "",
    billing_address: details.billing_address ?? "",
  };
}

export function cleanCustomerDetails(input: CustomerForm): CustomerDetails {
  const clean = (value: unknown) => typeof value === "string" ? value.trim() || null : null;
  return {
    full_name: clean(input.full_name),
    phone: clean(input.phone),
    email: clean(input.email),
    business_name: clean(input.business_name),
    vat_number: clean(input.vat_number),
    business_registration_number: clean(input.business_registration_number),
    billing_address: clean(input.billing_address),
  };
}
