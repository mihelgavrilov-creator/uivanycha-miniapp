
import React, { useEffect, useMemo, useState } from "react";
import { createRoot } from "react-dom/client";
import "./style.css";

const tg = window.Telegram?.WebApp;
tg?.ready();
tg?.expand();

const money = n => `${(n / 100).toFixed(2).replace(".", ",")} ₽`;
const initData = tg?.initData || "";

async function api(path, opts = {}) {
  const r = await fetch(path, {
    ...opts,
    headers: {
      "content-type": "application/json",
      "x-telegram-init-data": initData,
      ...opts.headers
    }
  });

  const d = await r.json();
  if (!r.ok) throw Error(d.error || "Ошибка");
  return d;
}

const emptyProduct = {
  name: "",
  category: "Сладости",
  description: "",
  price: "",
  image: ""
};

const statuses = ["Новый", "В сборке", "Готов к выдаче", "Получен", "Отменён"];

function App() {
  const [tab, setTab] = useState("Каталог");
  const [products, setProducts] = useState([]);
  const [cart, setCart] = useState({});
  const [orders, setOrders] = useState([]);
  const [profile, setProfile] = useState({
    name: tg?.initDataUnsafe?.user?.first_name || "",
    room: ""
  });
  const [category, setCategory] = useState("Все");
  const [search, setSearch] = useState("");
  const [message, setMessage] = useState("");

  const [isAdmin, setIsAdmin] = useState(false);
  const [adminProducts, setAdminProducts] = useState([]);
  const [adminOrders, setAdminOrders] = useState([]);
  const [productForm, setProductForm] = useState(emptyProduct);
  const [editingId, setEditingId] = useState(null);
  const [saving, setSaving] = useState(false);

  const categories = ["Все", ...new Set(products.map(p => p.category))];

  useEffect(() => {
    api("/api/products")
      .then(setProducts)
      .catch(e => setMessage(e.message));

    api("/api/profile")
      .then(setProfile)
      .catch(() => {});

    // Проверяем, есть ли у пользователя права администратора
    api("/api/admin/products")
      .then(data => {
        setIsAdmin(true);
        setAdminProducts(data);
      })
      .catch(() => setIsAdmin(false));
  }, []);

  useEffect(() => {
    if (tab === "Заказы") {
      api("/api/orders")
        .then(setOrders)
        .catch(e => setMessage(e.message));
    }

    if (tab === "Админка" && isAdmin) {
      loadAdmin();
    }
  }, [tab, isAdmin]);

  async function loadAdmin() {
    try {
      const [p, o] = await Promise.all([
        api("/api/admin/products"),
        api("/api/admin/orders")
      ]);
      setAdminProducts(p);
      setAdminOrders(o);
    } catch (e) {
      setMessage(e.message);
    }
  }

  const filtered = useMemo(
    () => products.filter(p =>
      (category === "Все" || p.category === category) &&
      p.name.toLowerCase().includes(search.toLowerCase())
    ),
    [products, category, search]
  );

  const entries = Object.entries(cart)
    .map(([id, qty]) => ({
      product: products.find(p => p.id === Number(id)),
      qty
    }))
    .filter(x => x.product);

  const total = entries.reduce(
    (s, x) => s + x.product.price * x.qty,
    0
  );

  const change = (id, d) => setCart(c => {
    const n = { ...c };
    const q = (n[id] || 0) + d;
    if (q <= 0) delete n[id];
    else n[id] = q;
    return n;
  });

  async function checkout() {
    try {
      const result = await api("/api/orders", {
        method: "POST",
        body: JSON.stringify({
          name: profile.name,
          room: profile.room,
          items: entries.map(x => ({
            id: x.product.id,
            qty: x.qty
          }))
        })
      });

      setCart({});
      setMessage(`Заказ №${result.orderId} оформлен! Заберите его в общежитии.`);
      setTab("Заказы");
    } catch (e) {
      setMessage(e.message);
    }
  }

  async function saveProfile() {
    try {
      await api("/api/profile", {
        method: "POST",
        body: JSON.stringify(profile)
      });
      setMessage("Профиль сохранён");
    } catch (e) {
      setMessage(e.message);
    }
  }

  // Выбор фотографии с телефона
  function selectPhoto(e) {
    const file = e.target.files?.[0];
    if (!file) return;

    if (!file.type.startsWith("image/")) {
      setMessage("Выберите файл изображения");
      return;
    }

    if (file.size > 5 * 1024 * 1024) {
      setMessage("Фото слишком большое. Максимум 5 МБ.");
      return;
    }

    const reader = new FileReader();

    reader.onload = () => {
      setProductForm(f => ({
        ...f,
        image: String(reader.result)
      }));
    };

    reader.onerror = () => setMessage("Не удалось прочитать фотографию");
    reader.readAsDataURL(file);
  }

  function editProduct(p) {
    setEditingId(p.id);
    setProductForm({
      name: p.name || "",
      category: p.category || "Сладости",
      description: p.description || "",
      price: (Number(p.price) / 100).toString(),
      image: p.image || ""
    });
    window.scrollTo(0, 0);
  }

  function resetProductForm() {
    setEditingId(null);
    setProductForm(emptyProduct);
  }

  async function saveProduct(e) {
    e.preventDefault();

    const rubles = Number(String(productForm.price).replace(",", "."));

    if (!productForm.name.trim() || !productForm.category.trim()) {
      setMessage("Заполните название и категорию");
      return;
    }

    if (!Number.isFinite(rubles) || rubles < 0) {
      setMessage("Укажите правильную цену");
      return;
    }

    const price = Math.round(rubles * 100);

    if (price > Number.MAX_SAFE_INTEGER) {
      setMessage("Слишком большая цена");
      return;
    }

    setSaving(true);

    try {
      const body = {
        name: productForm.name.trim(),
        category: productForm.category.trim(),
        description: productForm.description.trim(),
        price,
        image: productForm.image
      };

      if (editingId) {
        await api(`/api/admin/products/${editingId}`, {
          method: "PATCH",
          body: JSON.stringify(body)
        });
        setMessage("Товар обновлён");
      } else {
        await api("/api/admin/products", {
          method: "POST",
          body: JSON.stringify(body)
        });
        setMessage("Товар добавлен");
      }

      resetProductForm();
      await loadAdmin();
      const publicProducts = await api("/api/products");
      setProducts(publicProducts);
    } catch (e) {
      setMessage(e.message);
    } finally {
      setSaving(false);
    }
  }

  async function toggleProduct(p) {
    try {
      await api(`/api/admin/products/${p.id}`, {
        method: "PATCH",
        body: JSON.stringify({ available: !p.available })
      });
      await loadAdmin();
      setProducts(await api("/api/products"));
      setMessage(p.available ? "Товар скрыт" : "Товар опубликован");
    } catch (e) {
      setMessage(e.message);
    }
  }

  async function deleteProduct(p) {
    if (!window.confirm(`Удалить товар «${p.name}»?`)) return;

    try {
      await api(`/api/admin/products/${p.id}`, {
        method: "DELETE"
      });
      await loadAdmin();
      setProducts(await api("/api/products"));
      setMessage("Товар удалён");
    } catch (e) {
      setMessage(e.message);
    }
  }

  async function changeOrderStatus(id, status) {
    try {
      await api(`/api/admin/orders/${id}`, {
        method: "PATCH",
        body: JSON.stringify({ status })
      });
      await loadAdmin();
      setMessage(`Статус заказа №${id} обновлён`);
    } catch (e) {
      setMessage(e.message);
    }
  }

  return (
    <div className="app">
      <header>
        <div className="brand">
          <div className="logo">у</div>
          <div>
            <b>уИваныча</b>
            <small>Магазин в общежитии</small>
          </div>
        </div>
        <span className="open">● Открыт</span>
      </header>

      {message && (
        <div className="notice" onClick={() => setMessage("")}>
          {message}　×
        </div>
      )}

      {tab === "Каталог" && (
        <>
          <input
            className="search"
            placeholder="⌕  Найти по названию"
            value={search}
            onChange={e => setSearch(e.target.value)}
          />

          <div className="chips">
            {categories.map(c => (
              <button
                className={category === c ? "active" : ""}
                onClick={() => setCategory(c)}
                key={c}
              >
                {c}
              </button>
            ))}
          </div>

          <div className="section">
            <b>Все товары</b>
            <small>{filtered.length} позиций</small>
          </div>

          <div className="grid">
            {filtered.map(p => (
              <article className="product" key={p.id}>
                <div className="photo">
                  {p.image ? <img src={p.image} alt={p.name} /> : <span>🛍️</span>}
                </div>
                <b>{p.name}</b>
                <small>{p.description}</small>
                <strong>{money(p.price)}</strong>

                {cart[p.id] ? (
                  <div className="qty">
                    <button onClick={() => change(p.id, -1)}>−</button>
                    <b>{cart[p.id]}</b>
                    <button onClick={() => change(p.id, 1)}>+</button>
                  </div>
                ) : (
                  <button className="add" onClick={() => change(p.id, 1)}>
                    В корзину
                  </button>
                )}
              </article>
            ))}
          </div>
        </>
      )}

      {tab === "Корзина" && (
        <>
          <h2>Корзина</h2>
          <p className="muted">Самовывоз в общежитии · Оплата при получении</p>

          {!entries.length ? (
            <div className="empty">
              <b>Корзина пока пуста</b>
              <p>Добавьте что-нибудь из каталога.</p>
            </div>
          ) : (
            <>
              <div className="list">
                {entries.map(x => (
                  <div className="line" key={x.product.id}>
                    <div>
                      <b>{x.product.name}</b>
                      <small>{money(x.product.price)} за шт.</small>
                    </div>
                    <div className="qty">
                      <button onClick={() => change(x.product.id, -1)}>−</button>
                      {x.qty}
                      <button onClick={() => change(x.product.id, 1)}>+</button>
                    </div>
                  </div>
                ))}
              </div>

              <div className="total">
                <b>Итого</b>
                <strong>{money(total)}</strong>
              </div>

              <button className="primary full" onClick={checkout}>
                Оформить заказ
              </button>
            </>
          )}
        </>
      )}

      {tab === "Заказы" && (
        <>
          <h2>Мои заказы</h2>
          <p className="muted">Самовывоз · Оплата при получении</p>

          {!orders.length ? (
            <div className="empty">
              <b>Заказов пока нет</b>
              <p>Выберите товары в каталоге и оформите заказ.</p>
            </div>
          ) : (
            <div className="list">
              {orders.map(o => (
                <div className="order" key={o.id}>
                  <div className="orderhead">
                    <b>Заказ №{o.id}</b>
                    <span>{o.status}</span>
                  </div>
                  <small>{new Date(o.created_at + "Z").toLocaleString("ru-RU")}</small>
                  <p>{o.items.map(i => `${i.name} × ${i.qty}`).join(", ")}</p>
                  <strong>{money(o.total)}</strong>
                </div>
              ))}
            </div>
          )}
        </>
      )}

      {tab === "Профиль" && (
        <>
          <h2>Профиль</h2>
          <p className="muted">Данные для получения заказа в общежитии</p>

          <h2>Ваше имя</h2>
          <label>Имя</label>
          <input
            value={profile.name || ""}
            onChange={e => setProfile({ ...profile, name: e.target.value })}
            placeholder="Как к вам обращаться"
          />

          <label>Номер комнаты</label>
          <input
            value={profile.room || ""}
            onChange={e => setProfile({ ...profile, room: e.target.value })}
            placeholder="Например, 9401"
          />

          <button className="primary full" onClick={saveProfile}>
            Сохранить профиль
          </button>

          <div className="info">
            <b>уИваныча</b>
            <p>Самовывоз внутри общежития</p>
            <small>Оплата при получении</small>
          </div>
        </>
      )}

      {tab === "Админка" && isAdmin && (
        <>
          <h2>Панель администратора</h2>
          <p className="muted">Управление магазином уИваныча</p>

          <div className="info">
            <b>Добавить товар</b>
            <p>Заполни данные и выбери фотографию из галереи телефона.</p>
          </div>

          <form className="list" onSubmit={saveProduct}>
            <label>Название товара</label>
            <input
              required
              value={productForm.name}
              onChange={e => setProductForm({ ...productForm, name: e.target.value })}
              placeholder="Например, Red Bull"
            />

            <label>Категория</label>
            <input
              required
              value={productForm.category}
              onChange={e => setProductForm({ ...productForm, category: e.target.value })}
              placeholder="Энергетики, сладости, напитки..."
            />

            <label>Описание</label>
            <input
              value={productForm.description}
              onChange={e => setProductForm({ ...productForm, description: e.target.value })}
              placeholder="Краткое описание"
            />

            <label>Цена в рублях</label>
            <input
              required
              type="number"
              min="0"
              step="0.01"
              value={productForm.price}
              onChange={e => setProductForm({ ...productForm, price: e.target.value })}
              placeholder="154"
            />

            <label>Фотография товара</label>
            <input
              type="file"
              accept="image/*"
              onChange={selectPhoto}
            />

            {productForm.image && (
              <div className="photo">
                <img src={productForm.image} alt="Предпросмотр товара" />
              </div>
            )}

            <button className="primary full" type="submit" disabled={saving}>
              {saving ? "Сохраняю..." : editingId ? "Сохранить изменения" : "Добавить товар"}
            </button>

            {editingId && (
              <button type="button" className="add" onClick={resetProductForm}>
                Отменить редактирование
              </button>
            )}
          </form>

          <div className="section">
            <b>Товары магазина</b>
            <small>{adminProducts.length} позиций</small>
          </div>

          <div className="list">
            {adminProducts.map(p => (
              <div className="order" key={p.id}>
                <div className="line">
                  <div>
                    <b>{p.name}</b>
                    <small>{p.category} · {money(p.price)}</small>
                    <small>{p.available ? "Опубликован" : "Скрыт"}</small>
                  </div>
                  <div className="photo">
                    {p.image ? <img src={p.image} alt={p.name} /> : <span>🛍️</span>}
                  </div>
                </div>

                <div className="qty">
                  <button onClick={() => editProduct(p)}>Изменить</button>
                  <button onClick={() => toggleProduct(p)}>
                    {p.available ? "Скрыть" : "Показать"}
                  </button>
                  <button onClick={() => deleteProduct(p)}>Удалить</button>
                </div>
              </div>
            ))}
          </div>

          <div className="section">
            <b>Заказы покупателей</b>
            <small>{adminOrders.length}</small>
          </div>

          {!adminOrders.length ? (
            <div className="empty">Заказов пока нет</div>
          ) : (
            <div className="list">
              {adminOrders.map(o => (
                <div className="order" key={o.id}>
                  <div className="orderhead">
                    <b>Заказ №{o.id}</b>
                    <strong>{money(o.total)}</strong>
                  </div>

                  <p>{o.customer_name}, комната {o.room}</p>
                  <p>{o.items.map(i => `${i.name} × ${i.qty}`).join(", ")}</p>

                  <label>Статус заказа</label>
                  <select
                    value={o.status || "Новый"}
                    onChange={e => changeOrderStatus(o.id, e.target.value)}
                  >
                    {statuses.map(s => (
                      <option key={s} value={s}>{s}</option>
                    ))}
                  </select>
                </div>
              ))}
            </div>
          )}

          <button className="add full" onClick={loadAdmin}>
            Обновить данные
          </button>
        </>
      )}

      <nav>
        {[
          ["Каталог", "▦"],
          ["Корзина", "♧"],
          ["Заказы", "▤"],
          ["Профиль", "♙"],
          ...(isAdmin ? [["Админка", "⚙"]] : [])
        ].map(([t, i]) => (
          <button
            className={tab === t ? "selected" : ""}
            onClick={() => setTab(t)}
            key={t}
          >
            <span>{i}</span>
            {t}
            {t === "Корзина" && entries.length > 0 ? <em>{entries.length}</em> : null}
          </button>
        ))}
      </nav>
    </div>
  );
}

createRoot(document.getElementById("root")).render(<App />);

