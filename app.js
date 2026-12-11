(() => {
  "use strict";

  const demoProducts = [
    { id: "demo-1", name: "Reloj Aurora", category: "Relojes", price: 42, description: "Un clásico delicado para cada ocasión.", image: "icon/image.jpg", tag: "Favorito" },
    { id: "demo-2", name: "Aretes Brisa", category: "Accesorios", price: 18, description: "Un toque de luz, ligero y especial.", image: "icon/icontext.png", tag: "Nuevo" },
    { id: "demo-3", name: "Collar Estrella", category: "Joyería", price: 26, description: "Una pieza sutil para llevar contigo.", image: "icon/icon.png", tag: "Popular" },
    { id: "demo-4", name: "Pulsera Destello", category: "Joyería", price: 20, description: "Un pequeño detalle que dice mucho.", image: "icon/image.jpg", tag: "" }
  ];
  const grid = document.getElementById("productGrid");
  const categoriesEl = document.getElementById("categoryList");
  const statusEl = document.getElementById("catalogStatus");
  const cartKey = "kamari-cart-v1";
  let products = demoProducts;
  let activeCategory = "Todo";
  let query = "";
  let deferredInstall = null;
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

  function showToast(message) {
    const toast = document.getElementById("toast");
    toast.textContent = message;
    toast.classList.add("show");
    window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => toast.classList.remove("show"), 2600);
  }

  function getFilteredProducts() {
    return products.filter(product => (activeCategory === "Todo" || product.category === activeCategory)
      && `${product.name} ${product.category} ${product.description}`.toLocaleLowerCase("es").includes(query.toLocaleLowerCase("es")));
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
      grid.innerHTML = '<div class="empty-state">No encontramos piezas con esa búsqueda. Prueba otra categoría o palabra.</div>';
      return;
    }
    grid.innerHTML = shown.map(product => `
      <article class="product-card">
        <div class="product-image-wrap">
          <img class="product-image" src="${escapeHtml(product.image || "icon/image.jpg")}" alt="${escapeHtml(product.name)}" loading="lazy">
          ${product.tag ? `<span class="product-tag">${escapeHtml(product.tag)}</span>` : ""}
          <button class="favorite-button" type="button" data-add="${escapeHtml(product.id)}" aria-label="Añadir ${escapeHtml(product.name)} al carrito">♡</button>
        </div>
        <div class="product-info">
          <span class="product-category">${escapeHtml(product.category)}</span>
          <h3>${escapeHtml(product.name)}</h3>
          <p class="product-description">${escapeHtml(product.description || "")}</p>
          <div class="product-bottom"><span class="product-price">${money(product.price)}</span><button class="add-cart" type="button" data-add="${escapeHtml(product.id)}" aria-label="Añadir al carrito">+</button></div>
        </div>
      </article>`).join("");
    grid.querySelectorAll("[data-add]").forEach(button => button.addEventListener("click", () => addToCart(button.dataset.add)));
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
    if (!product) return;
    const existing = cart.find(item => item.id === id);
    if (existing) existing.quantity += 1;
    else cart.push({ id, quantity: 1 });
    saveCart();
    showToast(`${product.name} se añadió a tu carrito.`);
  }

  function renderCart() {
    const count = cart.reduce((total, item) => total + item.quantity, 0);
    document.getElementById("cartCount").textContent = count;
    document.getElementById("drawerCount").textContent = `(${count})`;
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
    document.body.style.overflow = open ? "hidden" : "";
    if (open) document.getElementById("closeCart").focus();
  }

  function contactHref() {
    const config = window.KAMARI_CONFIG || {};
    const phone = String(config.contactPhone || "").replace(/\D/g, "");
    const email = config.supportEmail || "kamarishop15@gmail.com";
    const items = cart.map(item => {
      const product = products.find(candidate => candidate.id === item.id);
      return product ? `• ${product.name} x${item.quantity} — ${money(product.price * item.quantity)}` : "";
    }).filter(Boolean);
    const message = items.length ? `Hola, me interesan estas piezas de Kamari Shop:\n${items.join("\n")}\n\n¿Me pueden ayudar?` : "Hola, me gustaría conocer más sobre Kamari Shop.";
    return phone ? `https://wa.me/${phone}?text=${encodeURIComponent(message)}` : `mailto:${email}?subject=${encodeURIComponent("Consulta Kamari Shop")}&body=${encodeURIComponent(message)}`;
  }

  async function loadCatalog() {
    const url = window.KAMARI_CONFIG && window.KAMARI_CONFIG.scriptUrl;
    if (!url) {
      setStatus("Catálogo de muestra · conecta Apps Script para publicar tus productos.");
      return;
    }
    try {
      const data = await window.KAMARI_API.jsonp(`${url}?action=products`);
      if (!data || data.ok !== true) throw new Error(data && data.error ? data.error : "No se pudo leer el catálogo.");
      if (!Array.isArray(data.products)) throw new Error("El catálogo no tiene el formato esperado.");
      products = data.products;
      if (data.settings) {
        window.KAMARI_CONFIG.contactPhone = data.settings.contactPhone || "";
        window.KAMARI_CONFIG.supportEmail = data.settings.supportEmail || "kamarishop15@gmail.com";
        document.getElementById("contactButton").href = `mailto:${encodeURIComponent(window.KAMARI_CONFIG.supportEmail)}`;
        document.querySelectorAll('.site-footer a[href^="mailto:"]').forEach(link => {
          link.href = `mailto:${encodeURIComponent(window.KAMARI_CONFIG.supportEmail)}`;
        });
      }
      renderCategories();
      renderProducts();
    } catch (error) {
      console.error("No se pudo cargar el catálogo de Kamari Shop.", error);
      setStatus("No se pudo conectar con el catálogo. Mostramos una selección de ejemplo.");
      products = demoProducts;
      renderCategories();
      renderProducts();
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
  document.getElementById("cartContact").addEventListener("click", () => { window.location.href = contactHref(); });
  document.getElementById("contactButton").addEventListener("click", event => {
    const phone = window.KAMARI_CONFIG && window.KAMARI_CONFIG.contactPhone;
    if (phone) event.currentTarget.href = contactHref();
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
    if (event.key === "Escape") openDrawer(false);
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
  loadCatalog();
})();
