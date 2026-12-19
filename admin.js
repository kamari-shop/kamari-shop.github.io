(() => {
  "use strict";

  const config = window.KAMARI_CONFIG || {};
  const tokenKey = "kamari-admin-token";
  let token = sessionStorage.getItem(tokenKey) || "";
  const loginPanel = document.getElementById("loginPanel");
  const dashboard = document.getElementById("dashboard");
  const esc = value => String(value ?? "").replace(/[&<>"']/g, char => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[char]));
  let toastTimer;

  function message(id, text) {
    document.getElementById(id).textContent = text;
  }

  function toast(text) {
    const el = document.getElementById("adminToast");
    el.textContent = text;
    el.classList.add("show");
    window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => el.classList.remove("show"), 2600);
  }

  async function api(action, data = {}, method = "POST") {
    if (method !== "POST") throw new Error("Método de solicitud no compatible.");
    return window.KAMARI_API.request(config.scriptUrl, action, { ...data, token });
  }

  function setLoggedIn(value) {
    loginPanel.hidden = value;
    dashboard.hidden = !value;
  }

  async function loadProducts() {
    const list = document.getElementById("productList");
    list.innerHTML = '<p class="empty-inventory">Cargando catálogo…</p>';
    const result = await api("adminProducts");
    const products = result.products || [];
    list.innerHTML = products.length ? products.map(product => `
      <div class="admin-product">
        <img src="${esc(product.image)}" alt="">
        <div><strong>${esc(product.name)}</strong><small>${esc(product.category)} · ${new Intl.NumberFormat("es", { style: "currency", currency: "USD" }).format(Number(product.price) || 0)}</small></div>
        <button type="button" data-delete="${esc(product.id)}">Eliminar</button>
      </div>`).join("") : '<p class="empty-inventory">Todavía no hay productos publicados.</p>';
    list.querySelectorAll("[data-delete]").forEach(button => button.addEventListener("click", async () => {
      if (!window.confirm("¿Eliminar este producto del catálogo?")) return;
      button.disabled = true;
      try {
        await api("deleteProduct", { id: button.dataset.delete });
        await loadProducts();
        toast("Producto eliminado.");
      } catch (error) {
        button.disabled = false;
        toast(error.message);
      }
    }));
  }

  async function loadSettings() {
    const result = await api("getSettings");
    const form = document.getElementById("settingsForm");
    const settings = result.settings || {};
    form.elements.contactPhone.value = settings.contactPhone || "";
    form.elements.supportEmail.value = settings.supportEmail || "";
    const methods = Array.isArray(settings.paymentMethods) ? settings.paymentMethods : [];
    form.elements.paymentMethods.value = methods.join("\n");
  }

  document.getElementById("loginForm").addEventListener("submit", async event => {
    event.preventDefault();
    const form = event.currentTarget;
    const submit = form.querySelector("button");
    const values = Object.fromEntries(new FormData(form));
    submit.disabled = true;
    message("loginMessage", "Verificando acceso…");
    try {
      const result = await api("login", { email: values.email, password: values.password });
      if (!result.token) throw new Error("El servidor no devolvió una sesión válida.");
      token = result.token;
      sessionStorage.setItem(tokenKey, token);
      setLoggedIn(true);
      await Promise.all([loadProducts(), loadSettings()]);
    } catch (error) {
      message("loginMessage", error.message);
    } finally {
      submit.disabled = false;
    }
  });

  document.getElementById("productForm").addEventListener("submit", async event => {
    event.preventDefault();
    const form = event.currentTarget;
    const submit = form.querySelector("button");
    const files = Array.from(form.elements.images.files || []);
    if (!files.length || files.length > 10) {
      message("productMessage", "Selecciona entre 1 y 10 imágenes.");
      return;
    }
    const allowedTypes = ["image/jpeg", "image/png", "image/webp", "image/gif"];
    const invalidFile = files.find(file => !allowedTypes.includes(file.type) || file.size > 5 * 1024 * 1024);
    if (invalidFile) {
      message("productMessage", `${invalidFile.name}: usa JPG, PNG, WebP o GIF de hasta 5 MB.`);
      return;
    }

    submit.disabled = true;
    message("productMessage", "Guardando producto…");
    let productId = "";
    try {
      const values = Object.fromEntries(new FormData(form));
      const created = await api("createProduct", {
        product: {
          name: values.name,
          category: values.category,
          price: Number(values.price),
          description: values.description,
          tag: values.tag
        }
      });
      productId = created.id;

      for (let index = 0; index < files.length; index += 1) {
        message("productMessage", `Subiendo imagen ${index + 1} de ${files.length}…`);
        const dataUrl = await new Promise((resolve, reject) => {
          const reader = new FileReader();
          reader.onerror = () => reject(new Error(`No se pudo leer ${files[index].name}.`));
          reader.onload = () => resolve(String(reader.result));
          reader.readAsDataURL(files[index]);
        });
        await api("addProductImage", { productId, imageDataUrl: dataUrl });
      }

      form.reset();
      message("productMessage", `Producto publicado con ${files.length} imágenes.`);
      await loadProducts();
    } catch (error) {
      if (productId) {
        try {
          await api("deleteProduct", { id: productId });
        } catch (cleanupError) {
          console.error("No se pudo revertir el producto incompleto.", cleanupError);
          message("productMessage", `${error.message} El producto quedó guardado parcialmente; puedes eliminarlo desde la lista.`);
          await loadProducts().catch(loadError => console.error("No se pudo actualizar la lista.", loadError));
          return;
        }
      }
      message("productMessage", error.message);
    } finally {
      submit.disabled = false;
    }
  });

  document.getElementById("settingsForm").addEventListener("submit", async event => {
    event.preventDefault();
    const form = event.currentTarget;
    const submit = form.querySelector("button[type=\"submit\"]");
    const values = Object.fromEntries(new FormData(form));
    const paymentMethods = String(values.paymentMethods || "")
      .split(/\r?\n|\||,/)
      .map(v => v.trim())
      .filter(Boolean);
    submit.disabled = true;
    message("settingsMessage", "Guardando datos…");
    try {
      const result = await api("saveSettings", {
        settings: {
          contactPhone: values.contactPhone || "",
          supportEmail: values.supportEmail || "",
          paymentMethods
        }
      });
      const saved = (result.settings && Array.isArray(result.settings.paymentMethods))
        ? result.settings.paymentMethods
        : paymentMethods;
      form.elements.paymentMethods.value = saved.join("\n");
      message("settingsMessage", "Datos de la tienda actualizados.");
      toast("Configuración guardada.");
    } catch (error) {
      message("settingsMessage", error.message);
    } finally {
      submit.disabled = false;
    }
  });

  document.getElementById("refreshButton").addEventListener("click", () => loadProducts().catch(error => toast(error.message)));
  document.getElementById("logoutButton").addEventListener("click", async () => {
    try { await api("logout"); } catch (error) { console.error("No se pudo cerrar la sesión en el servidor.", error); }
    token = "";
    sessionStorage.removeItem(tokenKey);
    setLoggedIn(false);
    message("loginMessage", "Sesión cerrada.");
  });

  if (token) {
    setLoggedIn(true);
    Promise.all([loadProducts(), loadSettings()]).catch(error => {
      token = "";
      sessionStorage.removeItem(tokenKey);
      setLoggedIn(false);
      message("loginMessage", `Tu sesión expiró o no se pudo validar. ${error.message}`);
    });
  } else {
    setLoggedIn(false);
  }
})();
