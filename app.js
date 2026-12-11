(() => {
  "use strict";

  const grid = document.getElementById("productGrid");
  const categoriesEl = document.getElementById("categoryList");
  const statusEl = document.getElementById("catalogStatus");
  const cartKey = "kamari-cart-v1";
  const catalogCacheKey = "kamari-catalog-v2";
  let products = [];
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

  function showToast(message) {
    const toast = document.getElementById("toast");
    toast.textContent = message;
    toast.classList.add("show");
    window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => toast.classList.remove("show"), 2600);
  }

  function readCatalogCache() {
    try {
      const cached = JSON.parse(localStorage.getItem(catalogCacheKey) || "null");
      if (cached && Array.isArray(cached.products)) return cached;
    } catch (error) {
      console.error("No se pudo leer el catálogo guardado.", error);
    }
    return null;
  }

  function saveCatalogCache(version, catalogProducts) {
    try {
      localStorage.setItem(catalogCacheKey, JSON.stringify({ version, products: catalogProducts }));
    } catch (error) {
      console.error("No se pudo guardar el catálogo en este dispositivo.", error);
    }
  }

  function applyPublicSettings(settings) {
    if (!settings) return;
    window.KAMARI_CONFIG.contactPhone = settings.contactPhone || "";
    window.KAMARI_CONFIG.supportEmail = settings.supportEmail || "kamarishop15@gmail.com";
    document.getElementById("contactButton").href = `mailto:${encodeURIComponent(window.KAMARI_CONFIG.supportEmail)}`;
    document.querySelectorAll('.site-footer a[href^="mailto:"]').forEach(link => {
      link.href = `mailto:${encodeURIComponent(window.KAMARI_CONFIG.supportEmail)}`;
    });
  }

  function getFilteredProducts() {
    return products.filter(product => (activeCategory === "Todo" || product.category === activeCategory)
      && `${product.name} ${product.category} ${product.description}`.toLocaleLowerCase("es").includes(query.toLocaleLowerCase("es")));
  }

  function getPublicId(product) {
    return product.publicId || `p${products.indexOf(product) + 1}`;
  }

  function getProductUrl(product) {
    return `${window.location.origin}${window.location.pathname}#${getPublicId(product)}`;
  }

  function productWhatsApp(product) {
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
          ${product.tag ? `<span class="product-tag">${escapeHtml(product.tag)}</span>` : ""}
          <button class="favorite-button" type="button" data-add="${escapeHtml(product.id)}" aria-label="Añadir ${escapeHtml(product.name)} al carrito">♡</button>
        </div>
        <div class="product-info">
          <span class="product-category">${escapeHtml(product.category)}</span>
          <h3><button class="product-title" type="button" data-open="${escapeHtml(getPublicId(product))}">${escapeHtml(product.name)}</button></h3>
          <p class="product-description">${escapeHtml(product.description || "")}</p>
          <div class="product-bottom"><span class="product-price">${money(product.price)}</span><button class="add-cart" type="button" data-add="${escapeHtml(product.id)}" aria-label="Añadir al carrito">+</button></div>
          <button class="product-whatsapp" type="button" data-whatsapp="${escapeHtml(product.id)}">Consultar por WhatsApp <span>↗</span></button>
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
    const images = Array.isArray(product.images) ? product.images.map(image => typeof image === "string" ? image : image.url).filter(Boolean) : [];
    if (!images.length && product.image) images.push(product.image);
    document.getElementById("detailCategory").textContent = product.category || "Kamari Shop";
    document.getElementById("detailName").textContent = product.name;
    document.getElementById("detailPrice").textContent = money(product.price);
    document.getElementById("detailDescription").textContent = product.description || "Una pieza especial de Kamari Shop.";
    document.getElementById("detailLinkId").textContent = `Enlace del producto: #${getPublicId(product)}`;
    const tag = document.getElementById("detailTag");
    tag.textContent = product.tag || "";
    tag.hidden = !product.tag;
    document.getElementById("detailImageCount").textContent = images.length ? `1 / ${images.length} imágenes` : "Sin imágenes";
    const mainImage = document.getElementById("detailMainImage");
    mainImage.src = images[0] || "icon/image.jpg";
    mainImage.alt = product.name;
    const thumbnails = document.getElementById("detailThumbnails");
    thumbnails.innerHTML = images.map((image, index) => `
      <button class="detail-thumbnail${index === 0 ? " active" : ""}" type="button" data-image-index="${index}" aria-label="Ver imagen ${index + 1} de ${escapeHtml(product.name)}">
        <img src="${escapeHtml(image)}" alt="">
      </button>`).join("");
    thumbnails.querySelectorAll("[data-image-index]").forEach(button => button.addEventListener("click", () => {
      const index = Number(button.dataset.imageIndex);
      mainImage.src = images[index];
      document.getElementById("detailImageCount").textContent = `${index + 1} / ${images.length} imágenes`;
      thumbnails.querySelectorAll(".detail-thumbnail").forEach(item => item.classList.toggle("active", item === button));
    }));
    document.getElementById("detailAddCart").onclick = () => addToCart(product.id);
    document.getElementById("detailWhatsApp").onclick = () => productWhatsApp(product);
    dialog.hidden = false;
    document.body.style.overflow = "hidden";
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
    document.body.style.overflow = "";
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
    const cached = readCatalogCache();
    if (cached) {
      products = cached.products;
      renderCategories();
      renderProducts();
      syncProductRoute();
    }
    if (!url) {
      renderCategories();
      renderProducts();
      setStatus(cached ? "Mostrando el catálogo guardado en este dispositivo." : "Conecta Apps Script para mostrar los productos publicados.");
      return;
    }
    try {
      let versionInfo = null;
      if (cached) {
        try {
          versionInfo = await window.KAMARI_API.jsonp(`${url}?action=version`, 5000);
        } catch (error) {
          console.warn("No se pudo comprobar la versión; se actualizará el catálogo.", error);
        }
        if (versionInfo && versionInfo.ok === true) {
          applyPublicSettings(versionInfo.settings);
          const remoteVersion = Number(versionInfo.version);
          if (Number.isFinite(remoteVersion) && String(cached.version) === String(remoteVersion)) {
            setStatus(`${products.length} ${products.length === 1 ? "pieza disponible" : "piezas disponibles"}`);
            return;
          }
        } else {
          versionInfo = null;
        }
      }

      const data = await window.KAMARI_API.jsonp(`${url}?action=products`);
      if (!data || data.ok !== true) throw new Error(data && data.error ? data.error : "No se pudo leer el catálogo.");
      if (!Array.isArray(data.products)) throw new Error("El catálogo no tiene el formato esperado.");
      products = data.products;
      applyPublicSettings(data.settings || (versionInfo && versionInfo.settings));
      saveCatalogCache(data.version ?? (versionInfo && versionInfo.version) ?? null, products);
      renderCategories();
      renderProducts();
      syncProductRoute();
    } catch (error) {
      console.error("No se pudo cargar el catálogo de Kamari Shop.", error);
      if (cached) {
        products = cached.products;
        renderCategories();
        renderProducts();
        syncProductRoute();
        setStatus("Mostrando el catálogo guardado; no se pudo comprobar si hay novedades.");
      } else {
        products = [];
        renderCategories();
        renderProducts();
        setStatus("No se pudo conectar con el catálogo. Inténtalo más tarde.");
        syncProductRoute();
      }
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
})();
