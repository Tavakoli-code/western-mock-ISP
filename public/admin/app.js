const state = {
  customers: [],
  selectedCustomerId: null,
  searchTimer: null,
};

const elements = {
  rows: document.querySelector("#customerRows"),
  empty: document.querySelector("#emptyState"),
  message: document.querySelector("#message"),
  search: document.querySelector("#searchInput"),
  customerDialog: document.querySelector("#customerDialog"),
  customerForm: document.querySelector("#customerForm"),
  customerDialogTitle: document.querySelector("#customerDialogTitle"),
  billsDialog: document.querySelector("#billsDialog"),
  billsDialogTitle: document.querySelector("#billsDialogTitle"),
  billList: document.querySelector("#billList"),
  billForm: document.querySelector("#billForm"),
  apiKeySettingsForm: document.querySelector("#apiKeySettingsForm"),
  apiKeyHeaderName: document.querySelector("#apiKeyHeaderName"),
  apiKeyStatus: document.querySelector("#apiKeyStatus"),
  newApiKey: document.querySelector("#newApiKey"),
  reloadApiKeySettingsButton: document.querySelector(
    "#reloadApiKeySettingsButton",
  ),
};

async function api(path, options = {}) {
  const response = await fetch(`/api/admin${path}`, {
    headers: {
      "Content-Type": "application/json",
      ...(options.headers || {}),
    },
    ...options,
  });

  if (response.status === 204) return null;

  const body = await response.json().catch(() => ({}));

  if (!response.ok) {
    throw new Error(
      body.message || `Request failed with HTTP ${response.status}`,
    );
  }

  return body;
}

function showMessage(text, isError = false) {
  elements.message.textContent = text;
  elements.message.classList.toggle("error", isError);
  elements.message.classList.remove("hidden");
  window.setTimeout(() => elements.message.classList.add("hidden"), 4500);
}

async function loadApiKeySettings() {
  try {
    const result = await api("/provider-api-key");

    const setting = result.data;

    elements.apiKeyHeaderName.value = setting.headerName || "X-API-Key";

    elements.apiKeyStatus.value = setting.apiKeyConfigured
      ? `Configured ••••${setting.apiKeyLast4 || ""}`
      : "Not configured";

    elements.newApiKey.value = "";
  } catch (error) {
    showMessage(error.message, true);
  }
}

async function saveApiKeySettings(event) {
  event.preventDefault();

  const headerName = elements.apiKeyHeaderName.value.trim();

  const newApiKey = elements.newApiKey.value.trim();

  const payload = {
    headerName,
  };

  /*
   * Empty key means:
   * keep the existing API key.
   */
  if (newApiKey) {
    payload.apiKey = newApiKey;
  }

  try {
    await api("/provider-api-key", {
      method: "PUT",
      body: JSON.stringify(payload),
    });

    showMessage(
      newApiKey
        ? "API key settings updated and key rotated"
        : "API key header updated",
    );

    await loadApiKeySettings();
  } catch (error) {
    showMessage(error.message, true);
  }
}

function escapeHtml(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

function money(amount, currency = "AFN") {
  return `${Number(amount).toFixed(2)} ${currency}`;
}

function formatDate(value) {
  if (!value) return "—";
  return new Intl.DateTimeFormat(undefined, { dateStyle: "medium" }).format(
    new Date(value),
  );
}

function renderCustomers() {
  elements.rows.innerHTML = state.customers
    .map((customer) => {
      const bill = customer.latestBill;
      return `
        <tr>
          <td>
            <div class="primary-text">${escapeHtml(customer.fullName)}</div>
            <div class="secondary-text">${escapeHtml(customer.customerNumber)}</div>
          </td>
          <td>
            <div>${escapeHtml(customer.phone)}</div>
            <div class="secondary-text">${escapeHtml(customer.email || "No email")}</div>
          </td>
          <td>
            <div>${escapeHtml(customer.packageName)}</div>
            <div class="secondary-text">${customer.bandwidthMbps} Mbps</div>
          </td>
          <td><span class="badge ${customer.status}">${escapeHtml(customer.status)}</span></td>
          <td>
            ${
              bill
                ? `
              <div>${money(bill.amount, bill.currency)}</div>
              <div class="secondary-text"><span class="badge ${bill.status}">${bill.status}</span> · ${formatDate(bill.dueDate)}</div>
            `
                : '<span class="secondary-text">No bills</span>'
            }
          </td>
          <td>
            <div class="actions">
              <button class="button secondary small" data-action="bills" data-id="${customer.id}">Bills</button>
              <button class="button secondary small" data-action="edit" data-id="${customer.id}">Edit</button>
              <button class="button danger small" data-action="delete" data-id="${customer.id}">Delete</button>
            </div>
          </td>
        </tr>`;
    })
    .join("");

  elements.empty.classList.toggle("hidden", state.customers.length > 0);
}

async function loadCustomers() {
  try {
    const query = new URLSearchParams({ limit: "100" });
    const search = elements.search.value.trim();
    if (search) query.set("search", search);

    const result = await api(`/customers?${query.toString()}`);
    state.customers = result.data;
    renderCustomers();
  } catch (error) {
    showMessage(error.message, true);
  }
}

function resetCustomerForm(customer = null) {
  elements.customerForm.reset();
  document.querySelector("#customerId").value = customer?.id || "";
  document.querySelector("#customerNumber").value =
    customer?.customerNumber || "";
  document.querySelector("#fullName").value = customer?.fullName || "";
  document.querySelector("#phone").value = customer?.phone || "";
  document.querySelector("#email").value = customer?.email || "";
  document.querySelector("#address").value = customer?.address || "";
  document.querySelector("#packageName").value = customer?.packageName || "";
  document.querySelector("#bandwidthMbps").value = customer?.bandwidthMbps ?? 5;
  document.querySelector("#customerStatus").value =
    customer?.status || "active";
  elements.customerDialogTitle.textContent = customer
    ? "Edit customer"
    : "Add customer";
}

async function saveCustomer(event) {
  event.preventDefault();
  const id = document.querySelector("#customerId").value;
  const payload = {
    customerNumber: document.querySelector("#customerNumber").value,
    fullName: document.querySelector("#fullName").value,
    phone: document.querySelector("#phone").value,
    email: document.querySelector("#email").value || null,
    address: document.querySelector("#address").value || null,
    packageName: document.querySelector("#packageName").value,
    bandwidthMbps: Number(document.querySelector("#bandwidthMbps").value),
    status: document.querySelector("#customerStatus").value,
  };

  try {
    await api(id ? `/customers/${id}` : "/customers", {
      method: id ? "PUT" : "POST",
      body: JSON.stringify(payload),
    });
    elements.customerDialog.close();
    showMessage(id ? "Customer updated" : "Customer created");
    await loadCustomers();
  } catch (error) {
    showMessage(error.message, true);
  }
}

async function deleteCustomer(id) {
  const customer = state.customers.find((item) => item.id === id);
  if (!customer || !window.confirm(`Delete ${customer.fullName}?`)) return;

  try {
    await api(`/customers/${id}`, { method: "DELETE" });
    showMessage("Customer deleted");
    await loadCustomers();
  } catch (error) {
    showMessage(error.message, true);
  }
}

function defaultBillValues(customer) {
  const now = new Date();
  const year = now.getUTCFullYear();
  const month = String(now.getUTCMonth() + 1).padStart(2, "0");
  const dateValue = `${year}-${month}-01`;
  const dueValue = `${year}-${month}-15`;
  document.querySelector("#billNumber").value =
    `WISP-BILL-${year}${month}-${customer.customerNumber.replace("WISP-", "")}`;
  document.querySelector("#billPeriod").value = `${year}-${month}`;
  document.querySelector("#billDescription").value =
    `Monthly internet subscription — ${customer.packageName}`;
  document.querySelector("#billAmount").value = "1500.00";
  document.querySelector("#billCurrency").value = "AFN";
  document.querySelector("#billIssuedAt").value = dateValue;
  document.querySelector("#billDueDate").value = dueValue;
  document.querySelector("#billStatus").value = "unpaid";
}

function renderBills(customer) {
  elements.billList.innerHTML = customer.bills.length
    ? customer.bills
        .map(
          (bill) => `
          <article class="bill-card">
            <div>
              <p class="primary-text">${escapeHtml(bill.billNumber)}</p>
              <p class="bill-meta">${escapeHtml(bill.description)}</p>
            </div>
            <div>
              <p>${money(bill.amount, bill.currency)}</p>
              <p class="bill-meta">Due ${formatDate(bill.dueDate)}</p>
            </div>
            <div><span class="badge ${bill.status}">${bill.status}</span></div>
            <div class="actions">
              ${bill.status !== "paid" ? `<button class="button secondary small" data-bill-action="paid" data-bill-id="${bill.id}">Mark paid</button>` : ""}
              ${bill.status === "paid" ? `<button class="button secondary small" data-bill-action="unpaid" data-bill-id="${bill.id}">Mark unpaid</button>` : ""}
            </div>
          </article>`,
        )
        .join("")
    : '<div class="empty"><h3>No bills</h3><p>Create a test bill below.</p></div>';
}

async function openBills(id) {
  try {
    const result = await api(`/customers/${id}`);
    const customer = result.data;
    state.selectedCustomerId = customer.id;
    elements.billsDialogTitle.textContent = `${customer.fullName} — bills`;
    renderBills(customer);
    defaultBillValues(customer);
    if (!elements.billsDialog.open) {
      elements.billsDialog.showModal();
    }
  } catch (error) {
    showMessage(error.message, true);
  }
}

async function saveBill(event) {
  event.preventDefault();
  if (!state.selectedCustomerId) return;

  const payload = {
    billNumber: document.querySelector("#billNumber").value,
    period: document.querySelector("#billPeriod").value,
    description: document.querySelector("#billDescription").value,
    amount: document.querySelector("#billAmount").value,
    currency: document.querySelector("#billCurrency").value,
    issuedAt: document.querySelector("#billIssuedAt").value,
    dueDate: document.querySelector("#billDueDate").value,
    status: document.querySelector("#billStatus").value,
  };

  try {
    await api(`/customers/${state.selectedCustomerId}/bills`, {
      method: "POST",
      body: JSON.stringify(payload),
    });
    showMessage("Bill created");
    await openBills(state.selectedCustomerId);
    await loadCustomers();
  } catch (error) {
    showMessage(error.message, true);
  }
}

async function updateBillStatus(id, status) {
  try {
    await api(`/bills/${id}`, {
      method: "PUT",
      body: JSON.stringify({ status }),
    });
    showMessage(`Bill marked ${status}`);
    await openBills(state.selectedCustomerId);
    await loadCustomers();
  } catch (error) {
    showMessage(error.message, true);
  }
}

document.querySelector("#addCustomerButton").addEventListener("click", () => {
  resetCustomerForm();
  elements.customerDialog.showModal();
});

document
  .querySelector("#reloadButton")
  .addEventListener("click", loadCustomers);
elements.customerForm.addEventListener("submit", saveCustomer);
elements.billForm.addEventListener("submit", saveBill);

elements.apiKeySettingsForm.addEventListener("submit", saveApiKeySettings);
elements.reloadApiKeySettingsButton.addEventListener(
  "click",
  loadApiKeySettings,
);

elements.search.addEventListener("input", () => {
  window.clearTimeout(state.searchTimer);
  state.searchTimer = window.setTimeout(loadCustomers, 250);
});

elements.rows.addEventListener("click", (event) => {
  const button = event.target.closest("button[data-action]");
  if (!button) return;
  const customer = state.customers.find(
    (item) => item.id === button.dataset.id,
  );

  if (button.dataset.action === "edit" && customer) {
    resetCustomerForm(customer);
    elements.customerDialog.showModal();
  }

  if (button.dataset.action === "bills") void openBills(button.dataset.id);
  if (button.dataset.action === "delete")
    void deleteCustomer(button.dataset.id);
});

elements.billList.addEventListener("click", (event) => {
  const button = event.target.closest("button[data-bill-action]");
  if (!button) return;
  void updateBillStatus(button.dataset.billId, button.dataset.billAction);
});

document.querySelectorAll("[data-close]").forEach((button) => {
  button.addEventListener("click", () =>
    document.querySelector(`#${button.dataset.close}`).close(),
  );
});

void loadApiKeySettings();
void loadCustomers();
