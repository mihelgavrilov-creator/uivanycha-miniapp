import React,{useEffect,useMemo,useState} from "react";
import{createRoot}from"react-dom/client";
import"./style.css";
const tg=window.Telegram?.WebApp;
tg?.ready();tg?.expand();
const money=n=>`${(n/100).toFixed(2).replace(".",",")} ₽`;
const initData=tg?.initData||"";
async function api(path,opts={}){const r=await fetch(path,{...opts,headers:{"content-type":"application/json","x-telegram-init-data":initData,...opts.headers}});const d=await r.json();if(!r.ok)throw Error(d.error||"Ошибка");return d}
function App(){
 const [tab,setTab]=useState("Каталог"),[products,setProducts]=useState([]),[cart,setCart]=useState({}),[orders,setOrders]=useState([]),[profile,setProfile]=useState({name:tg?.initDataUnsafe?.user?.first_name||"",room:""}),[category,setCategory]=useState("Все"),[search,setSearch]=useState(""),[message,setMessage]=useState("");
 const categories=["Все",...new Set(products.map(p=>p.category))];
 useEffect(()=>{api("/api/products").then(setProducts).catch(e=>setMessage(e.message));api("/api/profile").then(p=>setProfile(p)).catch(()=>{});},[]);
 useEffect(()=>{if(tab==="Заказы")api("/api/orders").then(setOrders).catch(e=>setMessage(e.message));},[tab]);
 const filtered=useMemo(()=>products.filter(p=>(category==="Все"||p.category===category)&&p.name.toLowerCase().includes(search.toLowerCase())),[products,category,search]);
 const entries=Object.entries(cart).map(([id,qty])=>({product:products.find(p=>p.id===Number(id)),qty})).filter(x=>x.product);
 const total=entries.reduce((s,x)=>s+x.product.price*x.qty,0);
 const change=(id,d)=>setCart(c=>{const n={...c},q=(n[id]||0)+d;if(q<=0)delete n[id];else n[id]=q;return n});
 async function checkout(){try{const result=await api("/api/orders",{method:"POST",body:JSON.stringify({name:profile.name,room:profile.room,items:entries.map(x=>({id:x.product.id,qty:x.qty}))})});setCart({});setMessage(`Заказ №${result.orderId} оформлен! Заберите его в общежитии.`);setTab("Заказы");}catch(e){setMessage(e.message)}}
 async function saveProfile(){try{await api("/api/profile",{method:"POST",body:JSON.stringify(profile)});setMessage("Профиль сохранён");}catch(e){setMessage(e.message)}}
 return <div className="app">
 <header><div className="brand"><div className="logo">у</div><div><b>уИваныча</b><small>Магазин в общежитии</small></div></div><span className="open">● Открыт</span></header>
 {message&&<div className="notice" onClick={()=>setMessage("")}>{message}　×</div>}
 {tab==="Каталог"&&<><input className="search" placeholder="⌕  Найти по названию" value={search} onChange={e=>setSearch(e.target.value)}/><div className="chips">{categories.map(c=><button className={category===c?"active":""} onClick={()=>setCategory(c)} key={c}>{c}</button>)}</div><div className="section"><b>Все товары</b><small>{filtered.length} позиций</small></div><div className="grid">{filtered.map(p=><article className="product" key={p.id}><div className="photo">{p.image?<img src={p.image}/>:<span>🛍️</span>}</div><b>{p.name}</b><small>{p.description}</small><strong>{money(p.price)}</strong>{cart[p.id]?<div className="qty"><button onClick={()=>change(p.id,-1)}>−</button><b>{cart[p.id]}</b><button onClick={()=>change(p.id,1)}>+</button></div>:<button className="add" onClick={()=>change(p.id,1)}>В корзину</button>}</article>)}</div></>}
 {tab==="Корзина"&&<><h2>Корзина</h2><p className="muted">Самовывоз в общежитии · Оплата при получении</p>{!entries.length?<div className="empty"><b>Корзина пока пуста</b><p>Добавьте что-нибудь из каталога.</p></div>:<><div className="list">{entries.map(x=><div className="line" key={x.product.id}><div><b>{x.product.name}</b><small>{money(x.product.price)} за шт.</small></div><div className="qty"><button onClick={()=>change(x.product.id,-1)}>−</button>{x.qty}<button onClick={()=>change(x.product.id,1)}>+</button></div></div>)}</div><div className="total"><b>Итого</b><strong>{money(total)}</strong></div><button className="primary full" onClick={checkout}>Оформить заказ</button></>}</>}
 {tab==="Заказы"&&<><h2>Мои заказы</h2><p className="muted">Самовывоз · Оплата при получении</p>{!orders.length?<div className="empty"><b>Заказов пока нет</b><p>Выберите товары в каталоге и оформите заказ.</p></div>:<div className="list">{orders.map(o=><div className="order" key={o.id}><div className="orderhead"><b>Заказ №{o.id}</b><span>{o.status}</span></div><small>{new Date(o.created_at+"Z").toLocaleString("ru-RU")}</small><p>{o.items.map(i=>`${i.name} × ${i.qty}`).join(", ")}</p><strong>{money(o.total)}</strong></div>)}</div>}</>}
 {tab==="Профиль"&&<><h2>Профиль</h2><p className="muted">Данные для получения заказа в общежитии</p><h2>Ваше имя</h2><label>Имя</label><input value={profile.name||""} onChange={e=>setProfile({...profile,name:e.target.value})} placeholder="Как к вам обращаться"/><label>Номер комнаты</label><input value={profile.room||""} onChange={e=>setProfile({...profile,room:e.target.value})} placeholder="Например, 9401"/><button className="primary full" onClick={saveProfile}>Сохранить профиль</button><div className="info"><b>уИваныча</b><p>Самовывоз внутри общежития</p><small>Оплата при получении</small></div></>}
 <nav>{[["Каталог","▦"],["Корзина","♧"],["Заказы","▤"],["Профиль","♙"]].map(([t,i])=><button className={tab===t?"selected":""} onClick={()=>setTab(t)} key={t}><span>{i}</span>{t}{t==="Корзина"&&entries.length>0?<em>{entries.length}</em>:null}</button>)}</nav>
 </div>
}
createRoot(document.getElementById("root")).render(<App/>);
