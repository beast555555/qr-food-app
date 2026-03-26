/* Shared JS for both:
   - Customer page: menu + cart + place order
   - Admin page: list orders from Supabase (with realtime updates)
*/

const STORAGE_KEYS = {
  cart: "qrfood_cart_v1",
  orders: "qrfood_orders_v1",
};
const ADMIN_PASSWORD = "1234";
const ADMIN_SESSION_KEY = "qrfood_admin_logged_in_v1";

// ============================
// Supabase (CLIENT) CONFIG
// ============================
// Paste your project URL + anon key here.
// Do NOT paste the service-role key (keep it secret).
const SUPABASE_URL = "https://mojvmpuvpgbotuvvganz.supabase.co";
const SUPABASE_ANON_KEY = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Im1vanZtcHV2cGdib3R1dnZnYW56Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzQ1MzM1MzYsImV4cCI6MjA5MDEwOTUzNn0.XDDmyjLMrLuBOdiVobmLmf1HCsBPvQZUhp59U42G6JI";

let supabaseClient = null;
let adminOrdersCache = [];
let adminRealtimeStarted = false;
let adminRealtimeChannel = null;
let adminFetchInFlight = false;

function getSupabaseClient() {
  if (supabaseClient) return supabaseClient;
  if (!window.supabase || !window.supabase.createClient) return null;
  if (!SUPABASE_URL || SUPABASE_URL.includes("PASTE") || !SUPABASE_ANON_KEY || SUPABASE_ANON_KEY.includes("PASTE")) {
    return null;
  }

  const { createClient } = window.supabase;
  supabaseClient = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    auth: { persistSession: false },
  });
  return supabaseClient;
}

async function fetchOrdersFromSupabase() {
  if (adminFetchInFlight) return;
  const supabase = getSupabaseClient();
  if (!supabase) return;
  adminFetchInFlight = true;

  try {
    let { data, error } = await supabase.from("orders").select("*");

    // Optional ordering: if your table has `created_at`
    if (!error) {
      // Re-run with ordering if supported; if it fails, we keep the data as-is.
      const ordered = await supabase
        .from("orders")
        .select("*")
        .order("created_at", { ascending: false });

      if (!ordered.error) {
        data = ordered.data;
        error = null;
      }
    }

    if (error) {
      console.error("Supabase fetch orders error:", error);
      adminOrdersCache = [];
    } else {
      adminOrdersCache = Array.isArray(data) ? data : [];
    }
  } finally {
    adminFetchInFlight = false;
  }

  renderOrders();
}

function startOrdersRealtime() {
  if (adminRealtimeStarted) return;
  const supabase = getSupabaseClient();
  if (!supabase) return;

  adminRealtimeStarted = true;
  adminRealtimeChannel = supabase
    .channel("orders-realtime")
    .on(
      "postgres_changes",
      { event: "INSERT", schema: "public", table: "orders" },
      (payload) => {
        const newRow = payload && payload.new ? payload.new : null;
        if (!newRow) return;
        adminOrdersCache.unshift(newRow);
        renderOrders();
      }
    )
    .subscribe();
}

const MENU = [
  {
    group: "Popular",
    items: [
      {
        id: "pizza-margherita",
        name: "Margherita Pizza",
        desc: "Cheese, tomato sauce, fresh basil.",
        priceCents: 850,
        icon: "🍕",
      },
      {
        id: "burger-classic",
        name: "Classic Burger",
        desc: "Beef patty, lettuce, cheese, house sauce.",
        priceCents: 750,
        icon: "🍔",
      },
      {
        id: "pasta-alfredo",
        name: "Creamy Alfredo Pasta",
        desc: "Garlic cream sauce with parmesan.",
        priceCents: 700,
        icon: "🍝",
      },
    ],
  },
  {
    group: "Sides",
    items: [
      {
        id: "fries",
        name: "French Fries",
        desc: "Crispy and salted. Great with any meal.",
        priceCents: 300,
        icon: "🍟",
      },
      {
        id: "garlic-bread",
        name: "Garlic Bread",
        desc: "Toasted bread with garlic butter.",
        priceCents: 350,
        icon: "🧄",
      },
    ],
  },
  {
    group: "Drinks",
    items: [
      {
        id: "cola",
        name: "Cola",
        desc: "Chilled classic cola.",
        priceCents: 200,
        icon: "🥤",
      },
      {
        id: "lemonade",
        name: "Lemonade",
        desc: "Fresh lemon taste (not too sweet).",
        priceCents: 250,
        icon: "🍋",
      },
    ],
  },
];

function centsToMoney(cents) {
  const amount = cents / 100;
  return `$${amount.toFixed(2)}`;
}

function formatDateTime(iso) {
  try {
    const d = new Date(iso);
    return d.toLocaleString();
  } catch {
    return iso;
  }
}

function allMenuItems() {
  return MENU.flatMap((g) => g.items);
}

function getMenuItemById(itemId) {
  return allMenuItems().find((x) => x.id === itemId);
}

function loadCart() {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.cart);
    const parsed = raw ? JSON.parse(raw) : {};
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

function saveCart(cartObj) {
  localStorage.setItem(STORAGE_KEYS.cart, JSON.stringify(cartObj));
}

function loadOrders() {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.orders);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function saveOrders(ordersArr) {
  localStorage.setItem(STORAGE_KEYS.orders, JSON.stringify(ordersArr));
}

function computeCartTotals(cartObj) {
  const items = [];
  let subtotalCents = 0;
  for (const [itemId, qty] of Object.entries(cartObj)) {
    const q = Number(qty);
    if (!Number.isFinite(q) || q <= 0) continue;
    const menuItem = getMenuItemById(itemId);
    if (!menuItem) continue;
    const lineTotalCents = menuItem.priceCents * q;
    subtotalCents += lineTotalCents;
    items.push({
      itemId,
      qty: q,
      name: menuItem.name,
      unitPriceCents: menuItem.priceCents,
      lineTotalCents,
    });
  }

  // Simple beginner-friendly tax: 0 by default.
  // If you want a tax, set TAX_RATE (example: 0.05 for 5%).
  const TAX_RATE = 0;
  const taxCents = Math.round(subtotalCents * TAX_RATE);
  const totalCents = subtotalCents + taxCents;

  return { items, subtotalCents, taxCents, totalCents };
}

function setCartButtonsDisabledState() {
  const cart = loadCart();
  const itemCount = Object.values(cart).reduce((sum, n) => sum + (Number(n) > 0 ? Number(n) : 0), 0);
  const placeBtn = document.getElementById("placeOrderBtn");
  const clearBtn = document.getElementById("clearCartBtn");
  const cartHint = document.getElementById("cartHint");
  const pill = document.getElementById("cartStatusPill");

  if (pill) pill.textContent = `Cart: ${itemCount} item${itemCount === 1 ? "" : "s"}`;
  if (cartHint)
    cartHint.textContent = itemCount > 0 ? "Ready to place your order." : "Add items to place an order.";

  if (placeBtn) placeBtn.disabled = itemCount <= 0;
  if (clearBtn) clearBtn.disabled = itemCount <= 0;
}

function renderMenu() {
  const menuRoot = document.getElementById("menu");
  if (!menuRoot) return;

  const groupsHtml = MENU.map((group) => {
    const itemsHtml = group.items
      .map((item) => {
        return `
          <div class="menuItem">
            <div class="menuItem__top">
              <div class="menuItem__icon" aria-hidden="true">${item.icon}</div>
              <div>
                <p class="menuItem__name">${item.name}</p>
                <p class="menuItem__desc">${item.desc}</p>
              </div>
            </div>
            <div class="menuItem__bottom">
              <div class="price">${centsToMoney(item.priceCents)}</div>
              <button class="btn btn--primary" data-add-item-id="${item.id}">
                Add
              </button>
            </div>
          </div>
        `;
      })
      .join("");

    return `
      <div class="menuGroup">
        <h3>${group.group}</h3>
        <div class="menuItems">${itemsHtml}</div>
      </div>
    `;
  }).join("");

  menuRoot.innerHTML = groupsHtml;
}

function renderCart() {
  const cartRoot = document.getElementById("cartItems");
  if (!cartRoot) return;

  const cart = loadCart();
  const totals = computeCartTotals(cart);

  const itemsHtml = totals.items.length
    ? totals.items
        .map((it) => {
          return `
            <li class="cartItem">
              <div class="cartItem__top">
                <div>
                  <p class="cartItem__name">${it.name}</p>
                  <div class="cartItem__meta">${centsToMoney(it.unitPriceCents)} each</div>
                </div>
                <div class="price">${centsToMoney(it.lineTotalCents)}</div>
              </div>

              <div class="qtyRow">
                <div class="qtyControls">
                  <button class="qtyBtn" data-qty-sub-item-id="${it.itemId}" aria-label="Decrease quantity">-</button>
                  <div class="qtyNumber" aria-label="Quantity">${it.qty}</div>
                  <button class="qtyBtn" data-qty-add-item-id="${it.itemId}" aria-label="Increase quantity">+</button>
                </div>
                <button class="btn btn--ghost" data-remove-item-id="${it.itemId}">
                  Remove
                </button>
              </div>
            </li>
          `;
        })
        .join("")
    : `<li class="cartItem" style="border-style:dashed; color: var(--muted);">
        Your cart is empty. Add items from the menu.
      </li>`;

  cartRoot.innerHTML = itemsHtml;

  const subtotalText = document.getElementById("subtotalText");
  const taxText = document.getElementById("taxText");
  const totalText = document.getElementById("totalText");

  if (subtotalText) subtotalText.textContent = centsToMoney(totals.subtotalCents);
  if (taxText) taxText.textContent = centsToMoney(totals.taxCents);
  if (totalText) totalText.textContent = centsToMoney(totals.totalCents);

  setCartButtonsDisabledState();
}

function addItemToCart(itemId, delta) {
  const cart = loadCart();
  const current = Number(cart[itemId] || 0);
  const next = current + delta;
  if (next <= 0) delete cart[itemId];
  else cart[itemId] = next;
  saveCart(cart);
}

function clearCart() {
  saveCart({});
}

async function placeOrder() {
  const cart = loadCart();
  const totals = computeCartTotals(cart);
  if (totals.items.length <= 0) return;
  const cartItemCount = totals.items.reduce((sum, it) => sum + (Number(it.qty) > 0 ? Number(it.qty) : 0), 0);
  const notesEl = document.getElementById("customerNotes");
  const notes = notesEl ? notesEl.value.trim() : "";

  const orderId = `ORD-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
  const placeBtn = document.getElementById("placeOrderBtn");
  const clearBtn = document.getElementById("clearCartBtn");
  if (placeBtn) placeBtn.disabled = true;
  if (clearBtn) clearBtn.disabled = true;

  const supabase = getSupabaseClient();
  const orderItems = totals.items.map((it) => ({
    itemId: it.itemId,
    name: it.name,
    qty: it.qty,
    unitPriceCents: it.unitPriceCents,
    lineTotalCents: it.lineTotalCents,
  }));

  if (!supabase) {
    const result = document.getElementById("orderResult");
    if (result) result.textContent = "Supabase is not configured. Paste your URL + anon key in script.js.";
    if (placeBtn) placeBtn.disabled = false;
    if (clearBtn) clearBtn.disabled = cartItemCount <= 0;
    return;
  }

  try {
    const { error } = await supabase
      .from("orders")
      .insert({
        order_number: orderId,
        items: orderItems,
        subtotal_cents: totals.subtotalCents,
        tax_cents: totals.taxCents,
        total_cents: totals.totalCents,
        customer_notes: notes || null,
      });

    if (error) {
      console.error("Supabase insert error:", error);
      const result = document.getElementById("orderResult");
      if (result) result.textContent = "Could not place order. Check console for details.";
      if (placeBtn) placeBtn.disabled = cartItemCount <= 0;
      if (clearBtn) clearBtn.disabled = cartItemCount <= 0;
      return;
    }
  } catch (e) {
    console.error("Supabase insert exception:", e);
    const result = document.getElementById("orderResult");
    if (result) result.textContent = "Could not place order due to a network error.";
    if (placeBtn) placeBtn.disabled = cartItemCount <= 0;
    if (clearBtn) clearBtn.disabled = cartItemCount <= 0;
    return;
  }

  clearCart();
  renderCart();

  const result = document.getElementById("orderResult");
  if (result) {
    result.textContent = `Order placed! Your order number is ${orderId}. Admin updates in real-time.`;
  }

  if (notesEl) notesEl.value = "";
}

function handleCustomerEvents() {
  // Add buttons (event delegation)
  document.addEventListener("click", (e) => {
    const addBtn = e.target.closest("[data-add-item-id]");
    if (addBtn) {
      const itemId = addBtn.getAttribute("data-add-item-id");
      if (itemId) addItemToCart(itemId, 1);
      renderCart();
      return;
    }

    const qtyAddBtn = e.target.closest("[data-qty-add-item-id]");
    if (qtyAddBtn) {
      const itemId = qtyAddBtn.getAttribute("data-qty-add-item-id");
      if (itemId) addItemToCart(itemId, 1);
      renderCart();
      return;
    }

    const qtySubBtn = e.target.closest("[data-qty-sub-item-id]");
    if (qtySubBtn) {
      const itemId = qtySubBtn.getAttribute("data-qty-sub-item-id");
      if (itemId) addItemToCart(itemId, -1);
      renderCart();
      return;
    }

    const removeBtn = e.target.closest("[data-remove-item-id]");
    if (removeBtn) {
      const itemId = removeBtn.getAttribute("data-remove-item-id");
      if (itemId) addItemToCart(itemId, -999999);
      renderCart();
      return;
    }
  });

  const placeBtn = document.getElementById("placeOrderBtn");
  if (placeBtn) placeBtn.addEventListener("click", placeOrder);

  const clearBtn = document.getElementById("clearCartBtn");
  if (clearBtn)
    clearBtn.addEventListener("click", () => {
      clearCart();
      renderCart();
      const result = document.getElementById("orderResult");
      if (result) result.textContent = "";
    });
}

/* Scan-first gate removed (kept code disabled)
let qrScanTimer = null;
let qrScanStream = null;

function stopQrScan() {
  if (qrScanTimer) {
    clearInterval(qrScanTimer);
    qrScanTimer = null;
  }
  if (qrScanStream) {
    try {
      qrScanStream.getTracks().forEach((t) => t.stop());
    } catch {
      // Ignore
    }
    qrScanStream = null;
  }
}

function showSelectedScanCode(code) {
  const selectedEl = document.getElementById("scanGateSelected");
  const codeTextEl = document.getElementById("scanCodeText");
  const rescanBtn = document.getElementById("rescanBtn");
  const startBtn = document.getElementById("startScanBtn");

  if (codeTextEl) codeTextEl.textContent = code;
  if (selectedEl) selectedEl.hidden = false;
  if (rescanBtn) rescanBtn.disabled = false;
  if (startBtn) startBtn.disabled = true;
}

function proceedAfterScan(code) {
  const orderAppEl = document.getElementById("orderApp");
  const scanGateEl = document.getElementById("scanGate");
  const scanInputEl = document.getElementById("scanCodeInput");
  const scanResultEl = document.getElementById("scanResult");

  if (!code) return;
  const trimmed = String(code).trim();
  if (!trimmed) return;

  stopQrScan();
  saveScanCode(trimmed);
  scanConfirmed = true;
  // New scan means a new table; keep it simple: clear cart.
  clearCart();

  if (scanInputEl) scanInputEl.value = "";
  if (scanResultEl) scanResultEl.textContent = "";

  showSelectedScanCode(trimmed);

  if (scanGateEl) scanGateEl.hidden = true;
  if (orderAppEl) orderAppEl.hidden = false;

  renderCart();
}

function startQrScan() {
  const scanVideo = document.getElementById("scanVideo");
  const scanResultEl = document.getElementById("scanResult");
  const scanInputEl = document.getElementById("scanCodeInput");
  const useCodeBtn = document.getElementById("useCodeBtn");

  if (!scanVideo) return;

  stopQrScan();

  if (!("BarcodeDetector" in window)) {
    if (scanResultEl) {
      scanResultEl.textContent =
        "Camera scanning not supported here. Please use the manual QR code box.";
    }
    if (scanInputEl) scanInputEl.focus();
    if (useCodeBtn) useCodeBtn.disabled = false;
    return;
  }

  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    if (scanResultEl) scanResultEl.textContent = "Camera not available. Use manual QR code box.";
    return;
  }

  const facingMode = "environment";

  navigator.mediaDevices
    .getUserMedia({ video: { facingMode } })
    .then((stream) => {
      qrScanStream = stream;
      scanVideo.srcObject = stream;

      const playPromise = scanVideo.play();
      if (playPromise && typeof playPromise.then === "function") {
        playPromise.catch(() => {
          // Ignore play errors; we'll still attempt detection.
        });
      }

      let detector = null;
      try {
        detector = new BarcodeDetector({ formats: ["qr_code"] });
      } catch {
        // Some browsers may not accept qr_code
        try {
          detector = new BarcodeDetector();
        } catch {
          detector = null;
        }
      }

      if (!detector) {
        if (scanResultEl) scanResultEl.textContent = "QR scanner failed to start. Use manual QR code box.";
        stopQrScan();
        return;
      }

      if (scanResultEl) scanResultEl.textContent = "Scanning...";

      qrScanTimer = setInterval(async () => {
        try {
          const barcodes = await detector.detect(scanVideo);
          if (!barcodes || barcodes.length === 0) return;

          const raw = barcodes[0].rawValue || barcodes[0].data;
          if (!raw) return;

          proceedAfterScan(raw);
        } catch {
          // Ignore transient detection errors.
        }
      }, 500);
    })
    .catch((err) => {
      if (scanResultEl) {
        scanResultEl.textContent =
          "Could not access camera. Please allow camera permission or use manual QR code box.";
        // Keep the message simple for beginners.
        if (err && err.name) scanResultEl.textContent += ` (${err.name})`;
      }
    });
}

function handleScanGateEvents() {
  const scanGateEl = document.getElementById("scanGate");
  const scanInputEl = document.getElementById("scanCodeInput");
  const useCodeBtn = document.getElementById("useCodeBtn");
  const startBtn = document.getElementById("startScanBtn");
  const rescanBtn = document.getElementById("rescanBtn");
  const scanResultEl = document.getElementById("scanResult");

  if (!scanGateEl) return;

  const readAndProceed = () => {
    const code = scanInputEl ? scanInputEl.value : "";
    proceedAfterScan(code);
  };

  if (scanInputEl && useCodeBtn) {
    const updateEnabled = () => {
      const val = String(scanInputEl.value || "").trim();
      useCodeBtn.disabled = val.length === 0;
    };
    scanInputEl.addEventListener("input", updateEnabled);
    updateEnabled();
  }

  if (useCodeBtn) {
    useCodeBtn.addEventListener("click", () => readAndProceed());
  }

  if (scanInputEl) {
    scanInputEl.addEventListener("keydown", (e) => {
      if (e.key === "Enter") readAndProceed();
    });
  }

  if (startBtn) {
    startBtn.addEventListener("click", () => {
      if (scanResultEl) scanResultEl.textContent = "";
      startQrScan();
    });
  }

  if (rescanBtn) {
    rescanBtn.addEventListener("click", () => {
      clearScanCode();
      scanConfirmed = false;
      stopQrScan();
      if (scanResultEl) scanResultEl.textContent = "Rescanning...";
      const selectedEl = document.getElementById("scanGateSelected");
      if (selectedEl) selectedEl.hidden = true;
      if (scanInputEl) scanInputEl.value = "";
      if (useCodeBtn) useCodeBtn.disabled = true;
      if (startBtn) startBtn.disabled = false;
      const orderAppEl = document.getElementById("orderApp");
      if (orderAppEl) orderAppEl.hidden = true;
      if (scanGateEl) scanGateEl.hidden = false;
      clearCart();
      renderCart();

      // Start camera again (best effort)
      startQrScan();
    });
  }
}

*/

function renderOrders() {
  const listRoot = document.getElementById("ordersList");
  if (!listRoot) return;
  const totalOrdersCountEl = document.getElementById("totalOrdersCount");
  const shownOrdersCountEl = document.getElementById("shownOrdersCount");
  const ordersCountEl = document.getElementById("ordersCount");

  const searchInput = document.getElementById("ordersSearchInput");
  const query = searchInput ? String(searchInput.value || "").trim().toLowerCase() : "";

  const base = Array.isArray(adminOrdersCache) ? adminOrdersCache : [];
  const filtered = query
    ? base.filter((order) => {
        const orderNumber = String(order.order_number || order.id || "");
        const notes = String(order.customer_notes || "");
        if (orderNumber.toLowerCase().includes(query)) return true;
        if (notes.toLowerCase().includes(query)) return true;
        if (Array.isArray(order.items)) {
          return order.items.some((it) => String(it.name || "").toLowerCase().includes(query));
        }
        return false;
      })
    : base;

  if (ordersCountEl) ordersCountEl.textContent = String(base.length);
  if (totalOrdersCountEl) totalOrdersCountEl.textContent = String(base.length);
  if (shownOrdersCountEl) shownOrdersCountEl.textContent = String(filtered.length);

  const isLoading = adminFetchInFlight && base.length === 0;
  if (filtered.length === 0) {
    const message = isLoading ? "Loading orders..." : query ? "No orders match your search." : "No orders yet.";
    listRoot.innerHTML = `<div class="orderCard" style="color: var(--muted); border-style:dashed;">
      ${escapeHtml(message)}
    </div>`;
    return;
  }

  listRoot.innerHTML = filtered
    .map((order) => {
      const itemsHtml = order.items
        .map((it) => {
          return `
            <div class="orderItemRow">
              <span>${it.name} x ${it.qty}</span>
              <span>${centsToMoney(it.lineTotalCents)}</span>
            </div>
          `;
        })
        .join("");

      const notesVal = order.customer_notes || order.customerNotes || "";
      const notesHtml = notesVal
        ? `<div class="orderNotes">
            <strong>Notes:</strong> ${escapeHtml(notesVal)}
          </div>`
        : `<div class="orderNotes" style="border-top-style:dashed; opacity: 0.9;">
            <strong>Notes:</strong> <span style="color: var(--muted);">None</span>
          </div>`;

      return `
        <div class="orderCard">
          <div class="orderHead">
            <div>
              <div class="orderId">${escapeHtml(order.order_number || order.id)}</div>
              <div class="orderTime">Placed: ${formatDateTime(order.created_at || order.createdAt)}</div>
            </div>
            <div class="orderTotal">${centsToMoney(order.total_cents || order.totalCents)}</div>
          </div>
          <div class="orderItems">
            ${itemsHtml}
          </div>
          ${notesHtml}
        </div>
      `;
    })
    .join("");
}

function escapeHtml(str) {
  return String(str)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

function handleAdminEvents() {
  const refreshBtn = document.getElementById("refreshBtn");
  if (refreshBtn && !refreshBtn.dataset.bound) {
    refreshBtn.dataset.bound = "1";
    refreshBtn.addEventListener("click", () => {
      fetchOrdersFromSupabase();
    });
  }

  const clearOrdersBtn = document.getElementById("clearOrdersBtn");
  if (clearOrdersBtn && !clearOrdersBtn.dataset.bound) {
    clearOrdersBtn.dataset.bound = "1";
    clearOrdersBtn.addEventListener("click", async () => {
      const ok = confirm("Clear all orders stored in Supabase?");
      if (!ok) return;

      const supabase = getSupabaseClient();
      if (!supabase) {
        const result = document.getElementById("ordersList");
        if (result) result.textContent = "Supabase is not configured.";
        return;
      }

      const { error } = await supabase.from("orders").delete();
      if (error) {
        console.error("Supabase delete orders error:", error);
        alert("Could not clear orders. Check console for details.");
        return;
      }

      adminOrdersCache = [];
      renderOrders();
    });
  }

  const searchInput = document.getElementById("ordersSearchInput");
  if (searchInput && !searchInput.dataset.bound) {
    searchInput.dataset.bound = "1";
    searchInput.addEventListener("input", () => renderOrders());
  }
}

function initCustomerPage() {
  renderMenu();
  renderCart();
  handleCustomerEvents();
}

function initAdminPage() {
  const loginRoot = document.getElementById("adminLogin");
  const panelRoot = document.getElementById("adminPanel");
  const topbar = document.getElementById("adminTopbar");
  const loginBtn = document.getElementById("adminLoginBtn");
  const passwordInput = document.getElementById("adminPasswordInput");
  const loginMessage = document.getElementById("adminLoginMessage");
  const logoutBtn = document.getElementById("logoutBtn");

  if (!panelRoot) return;

  let eventsBound = false;

  const showAdminPanel = () => {
    if (loginRoot) loginRoot.hidden = true;
    if (panelRoot) panelRoot.hidden = false;
    if (topbar) topbar.hidden = false;

    if (!eventsBound) {
      handleAdminEvents();
      eventsBound = true;
    }

    // Sync once login is confirmed
    fetchOrdersFromSupabase();
    startOrdersRealtime();

    // Render immediately (even before fetch finishes)
    renderOrders();
  };

  const showLogin = () => {
    if (loginRoot) loginRoot.hidden = false;
    if (panelRoot) panelRoot.hidden = true;
    if (topbar) topbar.hidden = true;
  };

  const isLoggedIn = sessionStorage.getItem(ADMIN_SESSION_KEY) === "1";
  if (isLoggedIn) showAdminPanel();
  else showLogin();

  if (loginBtn) {
    loginBtn.addEventListener("click", () => {
      const value = passwordInput ? passwordInput.value : "";
      if (value === ADMIN_PASSWORD) {
        sessionStorage.setItem(ADMIN_SESSION_KEY, "1");
        if (loginMessage) loginMessage.textContent = "Login successful.";
        showAdminPanel();
      } else if (loginMessage) {
        loginMessage.textContent = "Wrong password. Please try again.";
      }
    });
  }

  if (passwordInput) {
    passwordInput.addEventListener("keydown", (e) => {
      if (e.key === "Enter" && loginBtn) loginBtn.click();
    });
  }

  if (logoutBtn) {
    logoutBtn.addEventListener("click", () => {
      sessionStorage.removeItem(ADMIN_SESSION_KEY);
      if (passwordInput) passwordInput.value = "";
      if (loginMessage) loginMessage.textContent = "";

      const supabase = getSupabaseClient();
      if (supabase && adminRealtimeChannel) {
        supabase.removeChannel(adminRealtimeChannel);
      }
      adminRealtimeChannel = null;
      adminRealtimeStarted = false;
      adminOrdersCache = [];

      showLogin();
    });
  }
}

function init() {
  const menuEl = document.getElementById("menu");
  if (menuEl) initCustomerPage();

  const ordersListEl = document.getElementById("ordersList");
  if (ordersListEl) initAdminPage();
}

window.addEventListener("DOMContentLoaded", init);
