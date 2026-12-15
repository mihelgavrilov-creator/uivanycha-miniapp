
import "dotenv/config";
import express from "express";
import cors from "cors";
import crypto from "node:crypto";
import db from "./db.js";

const app = express();
app.use(cors());
app.use(express.json({ limit: "10mb" }));
const PORT = process.env.PORT || 3000;

function verifyTelegram(initData) {
  if (!process.env.BOT_TOKEN) return process.env.NODE_ENV !== "production";
  if (!initData) return false;

  const params = new URLSearchParams(initData);
  const hash = params.get("hash");
  if (!hash) return false;

  params.delete("hash");

  const dataCheckString = [...params.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([k, v]) => `${k}=${v}`)
    .join("\n");

  const secret = crypto.createHmac("sha256", "WebAppData")
    .update(process.env.BOT_TOKEN).digest();

  const calculated = crypto.createHmac("sha256", secret)
    .update(dataCheckString).digest("hex");

  return calculated === hash;
}

function telegramAuth(req, res, next) {
  const initData = req.headers["x-telegram-init-data"];

  if (!verifyTelegram(initData)) {
    return res.status(401).json({ error: "Не удалось подтвердить Telegram-пользователя" });
  }

  try {
    const params = new URLSearchParams(initData || "");
    req.tgUser = JSON.parse(params.get("user") || "{}");
  } catch {
    req.tgUser = {};
  }

  next();
}

function admin(req, res, next) {
  const adminIds = (process.env.ADMIN_IDS || "")
    .split(",").map(id => id.trim()).filter(Boolean);

  if (!req.tgUser?.id || !adminIds.includes(String(req.tgUser.id))) {
    return res.status(403).json({ error: "Нет доступа" });
  }

  next();
}

async function notifyAdmins(text) {
  if (!process.env.BOT_TOKEN || !process.env.ADMIN_IDS) return;

  for (const id of process.env.ADMIN_IDS.split(",").map(x => x.trim()).filter(Boolean)) {
    try {
      await fetch(`https://api.telegram.org/bot${process.env.BOT_TOKEN}/sendMessage`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ chat_id: id, text })
      });
    } catch (e) {
      console.error("Telegram notification failed", e);
    }
  }
}

// Каталог
app.get("/api/products", (_req, res) => {
  const rows = db.prepare(
    "SELECT * FROM products WHERE available=1 ORDER BY id DESC"
  ).all();

  res.json(rows);
});

// Профиль покупателя
app.get("/api/profile", telegramAuth, (req, res) => {
  const id = String(req.tgUser.id || "guest");

  res.json(
    db.prepare("SELECT * FROM profiles WHERE telegram_id=?").get(id) ||
    { telegram_id: id, name: req.tgUser.first_name || "", room: "" }
  );
});

app.post("/api/profile", telegramAuth, (req, res) => {
  const id = String(req.tgUser.id || "guest");
  const { name, room } = req.body;

  if (!String(name || "").trim() || !String(room || "").trim()) {
    return res.status(400).json({ error: "Укажите имя и номер комнаты" });
  }

  db.prepare(`
    INSERT INTO profiles(telegram_id,name,room) VALUES(?,?,?)
    ON CONFLICT(telegram_id) DO UPDATE SET
    name=excluded.name,room=excluded.room
  `).run(id, String(name).trim(), String(room).trim());

  res.json({ ok: true });
});

// Заказы покупателя
app.get("/api/orders", telegramAuth, (req, res) => {
  res.json(
    db.prepare("SELECT * FROM orders WHERE telegram_id=? ORDER BY id DESC")
      .all(String(req.tgUser.id || "guest"))
      .map(o => ({ ...o, items: JSON.parse(o.items) }))
  );
});

app.post("/api/orders", telegramAuth, async (req, res) => {
  const { name, room, items } = req.body;

  if (!String(name || "").trim() || !String(room || "").trim() ||
      !Array.isArray(items) || !items.length) {
    return res.status(400).json({ error: "Заполните имя, комнату и корзину" });
  }

  let total = 0;
  const safe = [];

  for (const item of items) {
    const product = db.prepare(
      "SELECT id,name,price FROM products WHERE id=? AND available=1"
    ).get(Number(item.id));

    const qty = Math.max(1, Math.min(50, Number(item.qty) || 1));

    if (!product) {
      return res.status(400).json({ error: "Один из товаров больше недоступен" });
    }

    total += product.price * qty;
    safe.push({ ...product, qty });
  }

  const id = String(req.tgUser.id || "guest");

  const info = db.prepare(`
    INSERT INTO orders(telegram_id,customer_name,room,items,total)
    VALUES(?,?,?,?,?)
  `).run(id, String(name).trim(), String(room).trim(), JSON.stringify(safe), total);

  await notifyAdmins(
    `🛒 Новый заказ #${info.lastInsertRowid}\n` +
    `${name}, комната ${room}\n` +
    `${safe.map(x => `${x.name} × ${x.qty}`).join("\n")}\n` +
    `Итого: ${(total / 100).toFixed(2)} ₽\nСамовывоз в общежитии.`
  );

  res.json({ ok: true, orderId: info.lastInsertRowid });
});

// Админка: список всех товаров
app.get("/api/admin/products", telegramAuth, admin, (_req, res) => {
  res.json(db.prepare("SELECT * FROM products ORDER BY id DESC").all());
});

// Админка: добавление товара
app.post("/api/admin/products", telegramAuth, admin, (req, res) => {
  const { name, category, description = "", price, image = "" } = req.body;

  if (!String(name || "").trim() || !String(category || "").trim() ||
      !Number.isInteger(Number(price)) || Number(price) < 0) {
    return res.status(400).json({
      error: "Проверьте название, категорию и цену в копейках"
    });
  }

  const info = db.prepare(`
    INSERT INTO products(name,category,description,price,image)
    VALUES(?,?,?,?,?)
  `).run(
    String(name).trim(),
    String(category).trim(),
    String(description),
    Number(price),
    String(image)
  );

  res.json({ id: info.lastInsertRowid });
});

// Админка: редактирование и скрытие товара
app.patch("/api/admin/products/:id", telegramAuth, admin, (req, res) => {
  const id = Number(req.params.id);
  const product = db.prepare("SELECT * FROM products WHERE id=?").get(id);

  if (!product) {
    return res.status(404).json({ error: "Товар не найден" });
  }

  const name = req.body.name !== undefined ? String(req.body.name).trim() : product.name;
  const category = req.body.category !== undefined ? String(req.body.category).trim() : product.category;
  const description = req.body.description !== undefined ? String(req.body.description) : product.description;
  const price = req.body.price !== undefined ? Number(req.body.price) : product.price;
  const image = req.body.image !== undefined ? String(req.body.image) : product.image;
  const available = req.body.available !== undefined
    ? (req.body.available ? 1 : 0)
    : product.available;

  if (!name || !category || !Number.isInteger(price) || price < 0) {
    return res.status(400).json({ error: "Проверьте название, категорию и цену" });
  }

  if (image.length > 9_000_000) {
    return res.status(400).json({ error: "Фотография слишком большая" });
  }

  db.prepare(`
    UPDATE products
    SET name=?, category=?, description=?, price=?, image=?, available=?
    WHERE id=?
  `).run(name, category, description, price, image, available, id);

  res.json({ ok: true });
});

// Админка: удаление товара
app.delete("/api/admin/products/:id", telegramAuth, admin, (req, res) => {
  db.prepare("DELETE FROM products WHERE id=?").run(Number(req.params.id));
  res.json({ ok: true });
});

// Админка: просмотр заказов
app.get("/api/admin/orders", telegramAuth, admin, (_req, res) => {
  res.json(
    db.prepare("SELECT * FROM orders ORDER BY id DESC LIMIT 100")
      .all()
      .map(o => ({ ...o, items: JSON.parse(o.items) }))
  );
});

// Админка: изменение статуса заказа
app.patch("/api/admin/orders/:id", telegramAuth, admin, (req, res) => {
  const allowed = ["Новый", "В сборке", "Готов к выдаче", "Получен", "Отменён"];

  if (!allowed.includes(req.body.status)) {
    return res.status(400).json({ error: "Недопустимый статус" });
  }

  db.prepare("UPDATE orders SET status=? WHERE id=?")
    .run(req.body.status, Number(req.params.id));

  res.json({ ok: true });
});

app.get("/health", (_req, res) => {
  res.json({ ok: true, shop: "уИваныча" });
});

app.listen(PORT, () => {
  console.log(`уИваныча API listening on ${PORT}`);
});

async function startBot() {
  if (!process.env.BOT_TOKEN || !process.env.WEBAPP_URL) {
    console.log("BOT_TOKEN или WEBAPP_URL не заданы — запуск бота пропущен.");
    return;
  }

  let offset = 0;
  const base = `https://api.telegram.org/bot${process.env.BOT_TOKEN}`;

  console.log("Telegram bot polling started");

  while (true) {
    try {
      const response = await fetch(`${base}/getUpdates?timeout=25&offset=${offset}`);
      const payload = await response.json();

      if (!payload.ok) {
        await new Promise(r => setTimeout(r, 3000));
        continue;
      }

      for (const update of payload.result || []) {
        offset = update.update_id + 1;
        const message = update.message;

        if (message?.text?.startsWith("/start")) {
          await fetch(`${base}/sendMessage`, {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({
              chat_id: message.chat.id,
              text: "Добро пожаловать в магазин уИваныча! 🛍️\nЗаказывайте товары и забирайте их в общежитии.",
              reply_markup: {
                inline_keyboard: [[{
                  text: "Открыть магазин",
                  web_app: { url: process.env.WEBAPP_URL }
                }]]
              }
            })
          });
        }
      }
    } catch (e) {
      console.error("Bot polling error:", e.message);
      await new Promise(r => setTimeout(r, 3000));
    }
  }
}

startBot();


// Telegram-бот
async function startBot() {
  if (!process.env.BOT_TOKEN || !process.env.WEBAPP_URL) {
    console.log("BOT_TOKEN или WEBAPP_URL не заданы — запуск бота пропущен.");
    return;
  }

  let offset = 0;
  const base = `https://api.telegram.org/bot${process.env.BOT_TOKEN}`;

  console.log("Telegram bot polling started");

  while (true) {
    try {
      const response = await fetch(`${base}/getUpdates?timeout=25&offset=${offset}`);
      const payload = await response.json();

      if (!payload.ok) {
        await new Promise(r => setTimeout(r, 3000));
        continue;
      }

      for (const update of payload.result || []) {
        offset = update.update_id + 1;
        const message = update.message;

        if (message?.text?.startsWith("/start")) {
          await fetch(`${base}/sendMessage`, {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({
              chat_id: message.chat.id,
              text: "Добро пожаловать в магазин уИваныча! 🛍️\nЗаказывайте товары и забирайте их в общежитии.",
              reply_markup: {
                inline_keyboard: [[{
                  text: "Открыть магазин",
                  web_app: { url: process.env.WEBAPP_URL }
                }]]
              }
            })
          });
        }
      }
    } catch (e) {
      console.error("Bot polling error:", e.message);
      await new Promise(r => setTimeout(r, 3000));
    }
  }
}

startBot();
