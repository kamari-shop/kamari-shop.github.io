(() => {
  "use strict";

  const grid = document.getElementById("productGrid");
  const categoriesEl = document.getElementById("categoryList");
  const statusEl = document.getElementById("catalogStatus");
  const cartKey = "kamari-cart-v1";
  const paymentKey = "kamari-payment-method";
  let products = [];
  let paymentMethods = [];
  let activeCategory = "Todo";
  let query = "";
  let deferredInstall = null;
  let detailProduct = null;
  let toastTimer;

  const readCart = () => {
    try {
      const value = JSON.parse(localStorage.getItem(cartKey) || "[]");
      return Array.isArray(value) ? value.filter(item => item && typeof item.id === "string" && Number.isInteger(item.quantity) && item.quantity > 0) : [];
    } catch (error) {
      console.error("No se pudo leer el carrito guardado.", error);
      return [];
    }
  };
  let cart = readCart();
  const money = value => new Intl.NumberFormat("es", { style: "currency", currency: "USD", maximumFractionDigits: 2 }).format(Number(value) || 0);
  const escapeHtml = value => String(value ?? "").replace(/[&<>"']/g, char => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[char]));
  const setStatus = message => { statusEl.textContent = message; };
  const syncBodyScroll = () => {
    const drawerOpen = document.getElementById("cartDrawer").classList.contains("open");
    const detailOpen = !document.getElementById("productDetail").hidden;
    document.body.style.overflow = (drawerOpen || detailOpen) ? "hidden" : "";
  };

  function showToast(message) {
    const toast = document.getElementById("toast");
    toast.textContent = message;
    toast.classList.add("show");
    window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => toast.classList.remove("show"), 2600);
  }

  function clearLegacyCatalogCache() {
    try {
      localStorage.removeItem("kamari-catalog-v2");
      localStorage.removeItem("kamari-catalog-v1");
    } catch (error) {
      console.warn("No se pudo limpiar la caché anterior.", error);
    }
  }

  function normalizePaymentMethods(value) {
    const source = Array.isArray(value) ? value : String(value || "").split(/\||\n|,/);
    const seen = new Set();
    const result = [];
    source.forEach(item => {
      const name = String(item || "").trim().slice(0, 40);
      const key = name.toLocaleLowerCase("es");
      if (!name || seen.has(key)) return;
      seen.add(key);
      result.push(name);
    });
    return result.slice(0, 12);
  }

  function selectedPaymentMethod() {
    const select = document.getElementById("paymentMethod");
    const value = select ? select.value : "";
    return paymentMethods.includes(value) ? value : "";
  }

  function renderPaymentMethods() {
    const select = document.getElementById("paymentMethod");
    const note = document.getElementById("paymentNote");
    if (!select) return;
    const saved = localStorage.getItem(paymentKey) || "";
    paymentMethods = normalizePaymentMethods(paymentMethods);
    select.innerHTML = '<option value="">Selecciona un método</option>' + paymentMethods.map(method =>
      `<option value="${escapeHtml(method)}">${escapeHtml(method)}</option>`
    ).join("");
    if (paymentMethods.includes(saved)) select.value = saved;
    if (note) {
      note.textContent = paymentMethods.length
        ? "Elige cómo prefieres pagar al consultar."
        : "La tienda aún no configuró métodos de pago. Puedes consultar igual.";
    }
  }

  function applyPublicSettings(settings) {
    if (!settings) return;
    window.KAMARI_CONFIG.contactPhone = settings.contactPhone || "";
    window.KAMARI_CONFIG.supportEmail = settings.supportEmail || "";
    window.KAMARI_CONFIG.paymentMethods = Array.isArray(settings.paymentMethods) ? settings.paymentMethods : [];
    paymentMethods = normalizePaymentMethods(window.KAMARI_CONFIG.paymentMethods);
    renderPaymentMethods();
  }

  function getFilteredProducts() {
    return [...products].sort((a, b) => {
      const aPublic = Number(String(a.publicId || "").replace(/\D/g, "")) || 0;
      const bPublic = Number(String(b.publicId || "").replace(/\D/g, "")) || 0;
      return bPublic - aPublic;
    }).filter(product => (activeCategory === "Todo" || product.category === activeCategory)
      && `${product.name} ${product.category} ${product.description}`.toLocaleLowerCase("es").includes(query.toLocaleLowerCase("es")));
  }

  function getPublicId(product) {
    return product.publicId || `p${products.indexOf(product) + 1}`;
  }

  function getProductUrl(product) {
    return `${window.location.origin}${window.location.pathname}#${getPublicId(product)}`;
  }

  function productWhatsApp(product) {
    if (product.available === false) {
      showToast("Este producto no está disponible actualmente.");
      return;
    }
    const phone = String((window.KAMARI_CONFIG || {}).contactPhone || "").replace(/\D/g, "");
    if (!phone) {
      showToast("La tienda aún no configuró su número de WhatsApp.");
      return;
    }
    const text = `Hola, me interesa adquirir el producto "${product.name}" de Kamari Shop. Lo vi aquí: ${getProductUrl(product)}`;
    window.open(`https://wa.me/${phone}?text=${encodeURIComponent(text)}`, "_blank", "noopener,noreferrer");
  }

  function renderCategories() {
    const categories = ["Todo", ...new Set(products.map(product => product.category).filter(Boolean))];
    categoriesEl.innerHTML = categories.map(category => `<button class="category-chip${activeCategory === category ? " active" : ""}" type="button" data-category="${escapeHtml(category)}">${escapeHtml(category)}</button>`).join("");
    categoriesEl.querySelectorAll("button").forEach(button => button.addEventListener("click", () => {
      activeCategory = button.dataset.category;
      renderCategories();
      renderProducts();
    }));
  }

  function renderProducts() {
    const shown = getFilteredProducts();
    setStatus(`${shown.length} ${shown.length === 1 ? "pieza disponible" : "piezas disponibles"}`);
    if (!shown.length) {
      grid.innerHTML = products.length
        ? '<div class="empty-state">No encontramos piezas con esa búsqueda. Prueba otra categoría o palabra.</div>'
        : '<div class="empty-state">Aún no hay productos publicados. Vuelve pronto para descubrir la colección de Kamari Shop.</div>';
      return;
    }
    grid.innerHTML = shown.map(product => `
      <article class="product-card">
        <div class="product-image-wrap">
          <button class="product-open" type="button" data-open="${escapeHtml(getPublicId(product))}" aria-label="Ver detalle de ${escapeHtml(product.name)}">
            <img class="product-image" src="${escapeHtml(product.image || "icon/image.jpg")}" alt="${escapeHtml(product.name)}" loading="lazy">
          </button>
          ${product.available === false ? '<span class="product-tag unavailable-tag">No disponible</span>' : (product.tag ? `<span class="product-tag">${escapeHtml(product.tag)}</span>` : "")}
          <button class="favorite-button" type="button" data-add="${escapeHtml(product.id)}" aria-label="${product.available === false ? "Producto no disponible" : `Añadir ${escapeHtml(product.name)} al carrito`}" ${product.available === false ? "disabled" : ""}>♡</button>
        </div>
        <div class="product-info">
          <span class="product-category">${escapeHtml(product.category)}</span>
          <h3><button class="product-title" type="button" data-open="${escapeHtml(getPublicId(product))}">${escapeHtml(product.name)}</button></h3>
          <p class="product-description">${escapeHtml(product.description || "")}</p>
          <div class="product-bottom"><span class="product-price">${money(product.price)}</span><button class="add-cart" type="button" data-add="${escapeHtml(product.id)}" aria-label="Añadir al carrito" ${product.available === false ? "disabled" : ""}>+</button></div>
          <button class="product-whatsapp${product.available === false ? " unavailable" : ""}" type="button" data-whatsapp="${escapeHtml(product.id)}" ${product.available === false ? "disabled" : ""}>${product.available === false ? "No disponible" : "Consultar por WhatsApp"} <span>${product.available === false ? "—" : "↗"}</span></button>
        </div>
      </article>`).join("");
    grid.querySelectorAll("[data-add]").forEach(button => button.addEventListener("click", () => addToCart(button.dataset.add)));
    grid.querySelectorAll("[data-open]").forEach(button => button.addEventListener("click", () => openProductDetail(button.dataset.open)));
    grid.querySelectorAll("[data-whatsapp]").forEach(button => button.addEventListener("click", () => {
      const product = products.find(item => item.id === button.dataset.whatsapp);
      if (product) productWhatsApp(product);
    }));
  }

  function renderProductDetail(product) {
    detailProduct = product;
    const dialog = document.getElementById("productDetail");
    const images = Array.isArray(product.images)
      ? product.images.map(image => typeof image === "string" ? image : (image && image.url)).filter(Boolean)
      : [];
    if (!images.length && product.image) images.push(product.image);
    const safeImages = images.length ? images : ["icon/image.jpg"];
    document.getElementById("detailCategory").textContent = product.category || "Kamari Shop";
    document.getElementById("detailName").textContent = product.name;
    document.getElementById("detailPrice").textContent = money(product.price);
    document.getElementById("detailDescription").textContent = product.description || "Una pieza especial de Kamari Shop.";
    const detailLink = document.getElementById("detailLinkId");
    if (detailLink) { detailLink.textContent = ""; detailLink.hidden = true; }
    const tag = document.getElementById("detailTag");
    tag.textContent = product.tag || "";
    tag.hidden = !product.tag;
    document.getElementById("detailImageCount").textContent = images.length ? `1 / ${images.length} imágenes` : "Sin imágenes";
    const mainImage = document.getElementById("detailMainImage");
    mainImage.src = safeImages[0];
    mainImage.alt = product.name;
    const thumbnails = document.getElementById("detailThumbnails");
    thumbnails.innerHTML = safeImages.length > 1 ? safeImages.map((image, index) => `
      <button class="detail-thumbnail${index === 0 ? " active" : ""}" type="button" data-image-index="${index}" aria-label="Ver imagen ${index + 1} de ${escapeHtml(product.name)}">
        <img src="${escapeHtml(image)}" alt="">
      </button>`).join("") : "";
    thumbnails.querySelectorAll("[data-image-index]").forEach(button => button.addEventListener("click", () => {
      const index = Number(button.dataset.imageIndex);
      mainImage.src = safeImages[index];
      document.getElementById("detailImageCount").textContent = `${index + 1} / ${safeImages.length} imágenes`;
      thumbnails.querySelectorAll(".detail-thumbnail").forEach(item => item.classList.toggle("active", item === button));
    }));
    const detailAddCart = document.getElementById("detailAddCart");
    const detailWhatsApp = document.getElementById("detailWhatsApp");
    detailAddCart.disabled = product.available === false;
    detailAddCart.textContent = product.available === false ? "Producto no disponible" : "Guardar en mi carrito ＋";
    detailWhatsApp.disabled = product.available === false;
    detailWhatsApp.textContent = product.available === false ? "No disponible" : "Consultar por WhatsApp ↗";
    detailAddCart.onclick = product.available === false ? null : () => addToCart(product.id);
    detailWhatsApp.onclick = product.available === false ? null : () => productWhatsApp(product);
    dialog.hidden = false;
    syncBodyScroll();
    document.getElementById("closeDetail").focus();
  }

  function openProductDetail(publicId) {
    const product = products.find(item => getPublicId(item) === publicId);
    if (!product) return;
    if (window.location.hash !== `#${publicId}`) {
      window.location.hash = publicId;
      return;
    }
    renderProductDetail(product);
  }

  function closeProductDetail(clearHash) {
    document.getElementById("productDetail").hidden = true;
    detailProduct = null;
    syncBodyScroll();
    if (clearHash && /^#p\d+$/i.test(window.location.hash)) {
      window.history.replaceState(null, "", window.location.pathname + window.location.search);
    }
  }

  function syncProductRoute() {
    const match = window.location.hash.match(/^#(p\d+)$/i);
    if (!match) {
      if (detailProduct) closeProductDetail(false);
      return;
    }
    const product = products.find(item => getPublicId(item) === match[1].toLowerCase());
    if (product) renderProductDetail(product);
    else if (detailProduct) closeProductDetail(false);
  }

  function saveCart() {
    try {
      localStorage.setItem(cartKey, JSON.stringify(cart));
    } catch (error) {
      console.error("No se pudo guardar el carrito.", error);
      showToast("No pudimos guardar el carrito en este dispositivo.");
    }
    renderCart();
  }

  function addToCart(id) {
    const product = products.find(item => item.id === id);
    if (!product || product.available === false) return;
    const existing = cart.find(item => item.id === id);
    if (existing) existing.quantity += 1;
    else cart.push({ id, quantity: 1 });
    saveCart();
    showToast(`${product.name} se añadió a tu carrito.`);
  }

  function renderCart() {
    const available = cart.filter(item => products.some(product => product.id === item.id && product.available !== false));
    if (available.length !== cart.length) {
      cart = available;
      try { localStorage.setItem(cartKey, JSON.stringify(cart)); } catch (error) { /* ignore */ }
    }
    const count = cart.reduce((total, item) => total + item.quantity, 0);
    const total = cart.reduce((sum, item) => {
      const product = products.find(candidate => candidate.id === item.id);
      return sum + (product ? (Number(product.price) || 0) * item.quantity : 0);
    }, 0);
    document.getElementById("cartCount").textContent = count;
    document.getElementById("drawerCount").textContent = `(${count})`;
    const totalEl = document.getElementById("cartTotal");
    if (totalEl) totalEl.textContent = money(total);
    const cartItems = document.getElementById("cartItems");
    if (!cart.length) {
      cartItems.innerHTML = '<div class="cart-empty">Tu carrito está esperando una pieza especial. ✦</div>';
      return;
    }
    cartItems.innerHTML = cart.map(item => {
      const product = products.find(candidate => candidate.id === item.id);
      if (!product) return "";
      return `<div class="cart-row"><img src="${escapeHtml(product.image || "icon/image.jpg")}" alt=""><div><h3>${escapeHtml(product.name)}</h3><small>${item.quantity} × ${money(product.price)}</small></div><button type="button" data-remove="${escapeHtml(item.id)}" aria-label="Quitar ${escapeHtml(product.name)}">Quitar</button></div>`;
    }).join("");
    cartItems.querySelectorAll("[data-remove]").forEach(button => button.addEventListener("click", () => {
      cart = cart.filter(item => item.id !== button.dataset.remove);
      saveCart();
    }));
  }

  function openDrawer(open) {
    const drawer = document.getElementById("cartDrawer");
    drawer.classList.toggle("open", open);
    drawer.setAttribute("aria-hidden", String(!open));
    document.getElementById("drawerBackdrop").hidden = !open;
    syncBodyScroll();
    if (open) document.getElementById("closeCart").focus();
  }

  function contactHref() {
    const config = window.KAMARI_CONFIG || {};
    const phone = String(config.contactPhone || "").replace(/\D/g, "");
    const email = config.supportEmail || "";
    const items = cart.map(item => {
      const product = products.find(candidate => candidate.id === item.id);
      return product ? `• ${product.name} x${item.quantity} — ${money(product.price * item.quantity)}` : "";
    }).filter(Boolean);
    const payment = selectedPaymentMethod();
    const total = cart.reduce((sum, item) => {
      const product = products.find(candidate => candidate.id === item.id);
      return sum + (product ? (Number(product.price) || 0) * item.quantity : 0);
    }, 0);
    let message = items.length
      ? `Hola, me interesan estas piezas de Kamari Shop:\n${items.join("\n")}\n\nTotal estimado: ${money(total)}`
      : "Hola, me gustaría conocer más sobre Kamari Shop.";
    if (payment) message += `\nMétodo de pago preferido: ${payment}`;
    message += "\n\n¿Me pueden ayudar?";
    if (phone) return `https://wa.me/${phone}?text=${encodeURIComponent(message)}`;
    if (email) return `mailto:${email}?subject=${encodeURIComponent("Consulta Kamari Shop")}&body=${encodeURIComponent(message)}`;
    return "";
  }

  async function loadCatalog() {
    const url = window.KAMARI_CONFIG && window.KAMARI_CONFIG.scriptUrl;
    if (!url) {
      renderCategories();
      renderProducts();
      renderCart();
      renderPaymentMethods();
      setStatus("No se pudo cargar el cat?logo en este momento.");
      return;
    }
    setStatus("Cargando catálogo…");
    try {
      const data = await window.KAMARI_API.jsonp(`${url}?action=products&_=${Date.now()}`);
      if (!data || data.ok !== true) throw new Error(data && data.error ? data.error : "No se pudo leer el catálogo.");
      if (!Array.isArray(data.products)) throw new Error("El catálogo no tiene el formato esperado.");
      products = data.products.map(product => ({
        ...product,
        available: product.available !== false
      }));
      applyPublicSettings(data.settings);
      renderCategories();
      renderProducts();
      renderCart();
      syncProductRoute();
    } catch (error) {
      console.error("No se pudo cargar el catálogo de Kamari Shop.", error);
      products = [];
      renderCategories();
      renderProducts();
      renderCart();
      renderPaymentMethods();
      setStatus("No se pudo conectar con el catálogo. Revisa tu conexión e inténtalo más tarde.");
      syncProductRoute();
    }
  }

  document.getElementById("searchInput").addEventListener("input", event => {
    query = event.target.value.trim();
    renderProducts();
  });
  document.getElementById("themeToggle").addEventListener("click", () => {
    document.body.classList.toggle("dark");
    const dark = document.body.classList.contains("dark");
    document.getElementById("themeIcon").textContent = dark ? "☀" : "☾";
    localStorage.setItem("kamari-theme", dark ? "dark" : "light");
  });
  if (localStorage.getItem("kamari-theme") === "dark") {
    document.body.classList.add("dark");
    document.getElementById("themeIcon").textContent = "☀";
  }
  document.getElementById("openCart").addEventListener("click", () => openDrawer(true));
  document.getElementById("closeCart").addEventListener("click", () => openDrawer(false));
  document.getElementById("drawerBackdrop").addEventListener("click", () => openDrawer(false));
  document.getElementById("closeDetail").addEventListener("click", () => closeProductDetail(true));
  window.addEventListener("hashchange", syncProductRoute);
  const paymentSelect = document.getElementById("paymentMethod");
  if (paymentSelect) paymentSelect.addEventListener("change", () => {
    try { localStorage.setItem(paymentKey, paymentSelect.value || ""); } catch (error) { /* ignore */ }
  });
  document.getElementById("cartContact").addEventListener("click", () => {
    if (!cart.length) { showToast("Tu carrito está vacío. Añade una pieza para consultar."); return; }
    window.location.href = contactHref();
  });
  document.getElementById("contactButton").addEventListener("click", event => {
    event.currentTarget.href = contactHref();
  });
  document.getElementById("year").textContent = new Date().getFullYear();
  const menuToggle = document.getElementById("menuToggle");
  menuToggle.addEventListener("click", () => {
    const nav = document.querySelector(".main-nav");
    const expanded = menuToggle.getAttribute("aria-expanded") === "true";
    menuToggle.setAttribute("aria-expanded", String(!expanded));
    nav.classList.toggle("show", !expanded);
  });
  document.querySelectorAll(".main-nav a").forEach(link => link.addEventListener("click", () => {
    document.querySelector(".main-nav").classList.remove("show");
    menuToggle.setAttribute("aria-expanded", "false");
  }));
  document.addEventListener("keydown", event => {
    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
      event.preventDefault();
      document.getElementById("searchInput").focus();
    }
    if (event.key === "Escape") {
      if (detailProduct) closeProductDetail(true);
      else openDrawer(false);
    }
  });

  window.addEventListener("beforeinstallprompt", event => {
    event.preventDefault();
    deferredInstall = event;
    document.getElementById("installButton").hidden = false;
  });
  window.addEventListener("appinstalled", () => {
    deferredInstall = null;
    document.getElementById("installButton").hidden = true;
    showToast("Kamari Shop ya está instalada.");
  });
  document.getElementById("installButton").addEventListener("click", async () => {
    if (!deferredInstall) {
      showToast("Usa el menú de tu navegador y elige «Instalar» o «Añadir a pantalla de inicio».");
      return;
    }
    deferredInstall.prompt();
    await deferredInstall.userChoice;
    deferredInstall = null;
    document.getElementById("installButton").hidden = true;
  });
  if ("serviceWorker" in navigator && location.protocol.startsWith("http")) {
    navigator.serviceWorker.register("./sw.js").catch(error => console.error("No se pudo activar el modo sin conexión.", error));
  }

  renderCategories();
  renderProducts();
  renderCart();
  syncProductRoute();
  loadCatalog();
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) loadCatalog();
  });
  window.setInterval(() => {
    if (!document.hidden) loadCatalog();
  }, 5000);
})();
