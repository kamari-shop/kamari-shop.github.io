(() => {
  "use strict";

  const config = window.KAMARI_CONFIG || {};
  const tokenKey = "kamari-admin-token";
  let token = sessionStorage.getItem(tokenKey) || "";
  const loginPanel = document.getElementById("loginPanel");
  const dashboard = document.getElementById("dashboard");
  const esc = value => String(value ?? "").replace(/[&<>"']/g, char => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[char]));
  let currentProducts = [];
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
    currentProducts = products;
    const categories = [...new Set(products.map(product => String(product.category || "").trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b, "es"));
    document.getElementById("categoryOptions").innerHTML = categories.map(category => `<option value="${esc(category)}"></option>`).join("");
    list.innerHTML = products.length ? products.map(product => `
      <div class="admin-product">
        <img src="${esc(product.image)}" alt="">
        <div><strong>${esc(product.name)}</strong><small>${esc(product.category)} · ${new Intl.NumberFormat("es", { style: "currency", currency: "USD" }).format(Number(product.price) || 0)} · ${product.available === false ? "No disponible" : "Disponible"}</small></div>
        <div class="admin-product-actions">
          <button type="button" class="availability-button ${product.available === false ? "is-unavailable" : "is-available"}" data-available="${esc(product.id)}" data-state="${product.available === false ? "false" : "true"}">${product.available === false ? "No disponible" : "Disponible"}</button>
          <button type="button" data-edit="${esc(product.id)}">Editar</button>
          <button type="button" data-delete="${esc(product.id)}">Eliminar</button>
        </div>
      </div>`).join("") : '<p class="empty-inventory">Todavía no hay productos publicados.</p>';
    list.querySelectorAll("[data-available]").forEach(button => button.addEventListener("click", async () => {
      button.disabled = true;
      const nextAvailable = button.dataset.state === "false";
      button.dataset.state = nextAvailable ? "true" : "false";
      button.textContent = nextAvailable ? "Disponible" : "No disponible";
      button.classList.toggle("is-available", nextAvailable);
      button.classList.toggle("is-unavailable", !nextAvailable);
      try {
        await api("setProductAvailability", { id: button.dataset.available, available: nextAvailable });
        await loadProducts();
        toast(nextAvailable ? "Producto marcado como disponible." : "Producto marcado como no disponible.");
      } catch (error) {
        button.disabled = false;
        toast(error.message);
      }
    }));
    list.querySelectorAll("[data-edit]").forEach(button => button.addEventListener("click", () => openEditor(button.dataset.edit)));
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

  function closeEditor() {
    document.getElementById("editBackdrop").hidden = true;
    document.getElementById("editProductForm").reset();
  }

  function openEditor(productId) {
    const product = currentProducts.find(item => item.id === productId);
    if (!product) return;
    const form = document.getElementById("editProductForm");
    form.elements.id.value = product.id;
    form.elements.name.value = product.name || "";
    form.elements.category.value = product.category || "";
    form.elements.price.value = product.price || 0;
    form.elements.description.value = product.description || "";
    if (form.elements.available) form.elements.available.checked = product.available !== false;
    message("editMessage", "");
    const images = Array.isArray(product.images) ? product.images : (product.image ? [product.image] : []);
    document.getElementById("editImages").innerHTML = images.length ? images.map((url, index) => `
      <div class="edit-image"><img src="${esc(url)}" alt="Imagen ${index + 1}"><button type="button" data-remove-image="${esc(url)}" aria-label="Eliminar imagen ${index + 1}">×</button></div>`).join("") : '<small class="field-help">Este producto no tiene imágenes.</small>';
    document.getElementById("editBackdrop").hidden = false;
  }

  async function removeEditorImage(button) {
    if (!window.confirm("¿Eliminar esta imagen del producto?")) return;
    button.disabled = true;
    try {
      const form = document.getElementById("editProductForm");
      await api("deleteProductImage", { productId: form.elements.id.value, imageUrl: button.dataset.removeImage });
      await loadProducts();
      openEditor(form.elements.id.value);
      toast("Imagen eliminada.");
    } catch (error) {
      button.disabled = false;
      message("editMessage", error.message);
    }
  }

  document.getElementById("closeEdit").addEventListener("click", closeEditor);
  document.getElementById("cancelEdit").addEventListener("click", closeEditor);
  document.getElementById("editBackdrop").addEventListener("click", event => {
    if (event.target.id === "editBackdrop") closeEditor();
  });
  document.getElementById("editImages").addEventListener("click", event => {
    const button = event.target.closest("[data-remove-image]");
    if (button) removeEditorImage(button);
  });

  document.getElementById("editProductForm").addEventListener("submit", async event => {
    event.preventDefault();
    const form = event.currentTarget;
    const submit = form.querySelector('button[type="submit"]');
    const values = Object.fromEntries(new FormData(form));
    const files = Array.from(form.elements.images.files || []);
    if (files.length > 15) {
      message("editMessage", "Puedes agregar hasta 15 imágenes por producto.");
      return;
    }
    const editedProduct = currentProducts.find(item => item.id === values.id);
    const existingImages = editedProduct ? ((Array.isArray(editedProduct.images) ? editedProduct.images : (editedProduct.image ? [editedProduct.image] : [])).length) : 0;
    if (existingImages + files.length > 15) {
      message("editMessage", `Este producto tendría ${existingImages + files.length} imágenes. El máximo permitido es 15.`);
      return;
    }
    const allowedTypes = ["image/jpeg", "image/png", "image/webp", "image/gif"];
    const invalidFile = files.find(file => !allowedTypes.includes(file.type) || file.size > 5 * 1024 * 1024);
    if (invalidFile) {
      message("editMessage", `${invalidFile.name}: usa JPG, PNG, WebP o GIF de hasta 5 MB.`);
      return;
    }
    submit.disabled = true;
    message("editMessage", "Guardando cambios…");
    try {
      await api("updateProduct", {
        id: values.id,
        product: {
          name: values.name,
          category: values.category,
          price: Number(values.price),
          description: values.description,
          available: form.elements.available.checked
        }
      });
      for (let index = 0; index < files.length; index += 1) {
        message("editMessage", `Subiendo imagen ${index + 1} de ${files.length}…`);
        const dataUrl = await new Promise((resolve, reject) => {
          const reader = new FileReader();
          reader.onerror = () => reject(new Error(`No se pudo leer ${files[index].name}.`));
          reader.onload = () => resolve(String(reader.result));
          reader.readAsDataURL(files[index]);
        });
        await api("addProductImage", { productId: values.id, imageDataUrl: dataUrl });
      }
      await loadProducts();
      closeEditor();
      toast("Producto actualizado.");
    } catch (error) {
      message("editMessage", error.message);
    } finally {
      submit.disabled = false;
    }
  });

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
    if (!files.length || files.length > 15) {
      message("productMessage", "Selecciona entre 1 y 15 imágenes.");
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
          available: form.elements.available.checked
        }
      });
      productId = created.id;
      await api("setProductAvailability", { id: productId, available: form.elements.available.checked });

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
    window.setInterval(() => {
      if (!document.hidden) loadProducts().catch(error => console.error("No se pudo actualizar el panel.", error));
    }, 3000);
  } else {
    setLoggedIn(false);
  }
})();
