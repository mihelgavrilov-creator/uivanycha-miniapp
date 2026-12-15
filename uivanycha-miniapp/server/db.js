import Database from "better-sqlite3";
const db = new Database("shop.sqlite");
db.pragma("journal_mode = WAL");
db.exec(`
CREATE TABLE IF NOT EXISTS products (
 id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, category TEXT NOT NULL,
 description TEXT DEFAULT '', price INTEGER NOT NULL, image TEXT DEFAULT '',
 available INTEGER DEFAULT 1
);
CREATE TABLE IF NOT EXISTS orders (
 id INTEGER PRIMARY KEY AUTOINCREMENT, telegram_id TEXT, customer_name TEXT NOT NULL,
 room TEXT NOT NULL, items TEXT NOT NULL, total INTEGER NOT NULL,
 status TEXT DEFAULT 'Новый', created_at TEXT DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS profiles (
 telegram_id TEXT PRIMARY KEY, name TEXT DEFAULT '', room TEXT DEFAULT ''
);
`);
const count = db.prepare("SELECT COUNT(*) AS n FROM products").get().n;
if (!count) {
 const insert = db.prepare("INSERT INTO products(name,category,description,price,image) VALUES(?,?,?,?,?)");
 [
  ["Adrenaline Rush","Энергетики","Энергетический напиток, 449 мл",15400,""],
  ["Snickers","Сладости","Шоколадный батончик, 50 г",7900,""],
  ["Добрый Кола","Напитки","Газированный напиток, 1 л",11900,""],
  ["Роллтон","Еда","Лапша быстрого приготовления",6500,""],
  ["Кириешки","Чипсы/сухарики","Сухарики, разные вкусы",4900,""],
  ["Доширак","Еда","Лапша быстрого приготовления",8900,""]
 ].forEach(p=>insert.run(...p));
}
export default db;
