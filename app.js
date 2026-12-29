"use strict";
const $=id=>document.getElementById(id), cards=window.CARDS||[], byKey=new Map(cards.map(c=>[c.key,c]));
const safeGet=(key,fallback)=>{try{return JSON.parse(localStorage.getItem(key))??fallback}catch{return fallback}};
const safeSet=(key,value)=>{try{localStorage.setItem(key,JSON.stringify(value));return true}catch{return false}};
const h=s=>String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"})[c]);
const ownLocal=safeGet("at-local-v1",{});let local=ownLocal;
let client=null,user=null,room=null,members=[],shared={},channel=null,poll=null,cloudBusy=false,syncing=false,connected=false,toastTimer=null,revision=0;
let scope="mine",statusFilter="all",batch=false,selected=new Set(),layout=safeGet("at-layout","grid"),page="cards",visible=[],advanced=false,groupBy=safeGet("at-group-by-v2","number");
let config=safeGet("at-config-v1",null)||window.AIKATSU_CONFIG||{url:"",key:""};
const types={"キュート":"#f5abc7","クール":"#a5caff","セクシー":"#dac1fe","ポップ":"#f6d18b"};
const rarities={ER:{color:"#e5b4ff",label:"アンコールレア"},PR:{color:"#f4cf80",label:"プレミアムレア"},R:{color:"#91d8f6",label:"レア"},N:{color:"#b7c4d4",label:"ノーマル"}};
const rarityOrder=["ER","PR","R","N"];
const typeOrder=["キュート","クール","セクシー","ポップ"];
const group=c=>c.id.split("-")[0];
const normalize=s=>String(s??"").normalize("NFKC").toLowerCase().replace(/[\s・ー‐−–]/g,"");
const blank={owned:false,wanted:false};
const isShared=()=>!!(user&&room);
const mate=()=>members.find(m=>m.user_id!==user?.id);
function own(key){return isShared()?(shared[user.id]?.[key]||blank):(local[key]||blank)}
function other(key){let m=mate();return m?(shared[m.user_id]?.[key]||blank):blank}
function current(key){const a=own(key),b=other(key);return scope==="mine"?a:scope==="partner"?b:{owned:a.owned||b.owned,wanted:a.wanted||b.wanted}}
function toast(message){$("toast").textContent=message;$("toast").classList.add("show");clearTimeout(toastTimer);toastTimer=setTimeout(()=>$("toast").classList.remove("show"),3200)}
function setStatus(){const el=$("syncStatus");el.classList.toggle("online",isShared()&&connected);$("statusText").textContent=isShared()?(connected?"共有中":"同期未接続"):(user?"未参加":"この端末");}
function nameForScope(){return scope==="mine"?(members.find(m=>m.user_id===user?.id)?.display_name||"自分"):scope==="partner"?(mate()?.display_name||"相手"):"ふたり"}
function getVisible(){
 const search=normalize($("search").value),series=$("series").value,rarity=$("rarity").value,variant=$("variant").value,type=$("type").value,brand=$("brand").value,category=$("category").value;
 return cards.filter(c=>{
  if(series&&group(c)!==series||rarity&&c.rarity!==rarity||variant&&c.variant!==variant||type&&c.type!==type||brand&&c.brand!==brand||category&&c.category!==category)return false;
  if(search&&!normalize([c.id,c.key,c.name,c.brand,c.type,c.category,c.variant,c.rarity].join(" ")).includes(search))return false;
  const t=current(c.key);return statusFilter==="all"||statusFilter==="owned"&&t.owned||statusFilter==="wanted"&&t.wanted||statusFilter==="missing"&&!t.owned
 });
}
function renderSummary(){
 let total=cards.length,owned=cards.filter(c=>current(c.key).owned).length,wanted=cards.filter(c=>current(c.key).wanted).length,pct=total?Math.round(owned/total*100):0;
 $("ownedCount").textContent=owned;$("totalCount").textContent="/ "+total+" 種";$("wantedCount").textContent=wanted;$("completion").textContent=pct+"%";$("progressBar").style.width=pct+"%";
 $("scopeCaption").textContent=scope==="mine"?"MY COLLECTION":scope==="partner"?"PARTNER COLLECTION":"OUR COLLECTION";
 $("heroSubtitle").textContent=nameForScope()+"の所持カード ・ 通常／パラレル別";
 $("seriesProgress").innerHTML=[["E1","1弾"],["E2","2弾"],["EP","プロモ"]].map(([g,n])=>{let set=cards.filter(c=>group(c)===g);return '<span>'+n+'<b>'+set.filter(c=>current(c.key).owned).length+' / '+set.length+'</b></span>'}).join("");
 document.querySelectorAll("[data-scope]").forEach(b=>{b.classList.toggle("active",b.dataset.scope===scope);b.disabled=b.dataset.scope==="partner"&&!mate()||b.dataset.scope==="both"&&!mate();b.setAttribute("aria-pressed",String(b.dataset.scope===scope))})
}
function officialLink(c){return "https://dcd.aikatsu.com/encore/cardlist/?search=true&free="+encodeURIComponent(c.id+"_"+c.rarity)}
function cardHtml(c){
 const a=own(c.key),b=other(c.key),v=current(c.key),p=mate(),chosen=selected.has(c.key),isEdit=scope!=="partner",color=types[c.type]||"#b9c7d8",rareColor=rarities[c.rarity]?.color||"#b9c7d8",stateClass=v.owned?" is-owned":"",selectionClass=chosen?" is-selected":"";
 const action=batch?'<button class="select-card '+(chosen?'checked':'')+'" data-action="select" aria-pressed="'+chosen+'">'+(chosen?'✓ 選択済み':'＋ 選択する')+'</button>':isEdit?'<div class="card-actions"><button class="own '+(a.owned?'on':'')+'" data-action="own" aria-pressed="'+a.owned+'" aria-label="'+h(c.name)+' 所持チェック"><span>'+(a.owned?'✓':'○')+'</span>'+(a.owned?'所持済み':'所持')+'</button><button class="want '+(a.wanted?'on':'')+'" data-action="want" aria-pressed="'+a.wanted+'" aria-label="'+h(c.name)+' 欲しい"><span>'+(a.wanted?'♥':'♡')+'</span>欲しい</button></div>':'<div class="card-actions"><span class="partner-pill '+(b.owned?'yes':'')+'">'+(b.owned?'✓ 所持済み':'未所持')+'</span><span class="partner-pill">'+(b.wanted?'♥ 欲しい':'―')+'</span></div>';
 return '<article class="card-item'+stateClass+selectionClass+'" data-key="'+h(c.key)+'" style="--accent:'+color+';--rare-color:'+rareColor+'"><div class="card-top"><span class="card-id">'+h(c.id)+'</span><span class="tag" title="'+h(rarities[c.rarity]?.label||c.rarity)+'">'+h(c.rarity)+'</span><span class="variant-label '+(c.variant==="パラレル"?'parallel':'')+'">'+(c.variant==="パラレル"?'✧ パラレル':group(c)==="EP"?"プロモーション":"通常版")+'</span></div><div class="card-body"><div class="card-name">'+h(c.name)+'</div><div class="meta"><span class="type-chip"><i></i>'+h(c.type)+'</span><span class="category-label">'+h(c.category)+'</span><br>'+h(c.brand)+'</div><div class="detail-row"><a class="official" href="'+h(officialLink(c))+'" target="_blank" rel="noopener" aria-label="'+h(c.id)+' 公式カード画像を確認">公式画像 ↗</a>'+(p&&scope!=="partner"?'<span class="partner-pill '+(b.owned?'yes':'')+'">'+h(p.display_name)+' '+(b.owned?'✓':'○')+(b.wanted?' ♥':'')+'</span>':'')+'</div>'+action+'</div></article>';
}
function groupedCardHtml(list){
 if(groupBy==="number"||!["rarity","type"].includes(groupBy))return list.map(cardHtml).join("");
 const field=groupBy, order=field==="rarity"?rarityOrder:typeOrder;
 const labels=[...order,...[...new Set(list.map(c=>c[field]))].filter(v=>!order.includes(v))];
 return labels.map(v=>{
  const set=list.filter(c=>c[field]===v);if(!set.length)return "";
  const color=field==="rarity"?(rarities[v]?.color||"#b9c7d8"):(types[v]||"#b9c7d8");
  const label=field==="rarity"?v+"  "+(rarities[v]?.label||""):v;
  const owned=set.filter(c=>current(c.key).owned).length;
  return '<div class="group-heading" style="--group-color:'+color+'"><h3><i></i>'+h(label)+'</h3><span>'+owned+' / '+set.length+' 所持</span></div>'+set.map(cardHtml).join("");
 }).join("");
}
function render(){
 if(scope!=="mine"&&!mate()){scope="mine";batch=false;selected.clear()}
 renderSummary();visible=getVisible();const mode=scope==="partner";if(mode){batch=false;selected.clear()}
 $("cardList").classList.toggle("list-mode",layout==="list");$("layoutToggle").textContent=layout==="list"?"▦ グリッド":"▤ リスト";
 $("cardList").innerHTML=groupedCardHtml(visible);$("emptyState").hidden=visible.length>0;
 $("resultCount").textContent=visible.length+" / "+cards.length+" 種を表示";
 $("listHeading").textContent=statusFilter==="wanted"?"欲しいカード":"カード一覧";
 $("batchBar").hidden=!batch;$("batchToggle").classList.toggle("gold",batch);$("batchToggle").classList.toggle("secondary",!batch);$("batchToggle").textContent=batch?"選択を終了":"☑ 一括選択";$("batchToggle").disabled=mode;
 $("selectedCount").textContent=selected.size+" 件選択";document.querySelectorAll("[data-batch]").forEach(b=>b.disabled=!selected.size||cloudBusy);
 document.querySelectorAll("[data-filter]").forEach(b=>{b.classList.toggle("active",b.dataset.filter===statusFilter);b.setAttribute("aria-pressed",String(b.dataset.filter===statusFilter))});
 document.querySelectorAll("[data-page]").forEach(b=>{if(b.closest("nav")){b.classList.toggle("active",b.dataset.page===page);b.setAttribute("aria-current",b.dataset.page===page?"page":"false")}});
 document.querySelectorAll("[data-group-by]").forEach(b=>{const active=b.dataset.groupBy===groupBy;b.classList.toggle("active",active);b.setAttribute("aria-pressed",String(active))});
 $("clearSearch").hidden=!$("search").value;
 setStatus();
}
function setPage(next){page=next;$("collectionPage").hidden=next==="share";$("sharePage").hidden=next!=="share";if(next==="wishlist")statusFilter="wanted";else if(next==="cards")statusFilter="all";batch=false;selected.clear();render();renderShare();window.scrollTo({top:0,behavior:"instant"})}
function reset(){["search","series","rarity","variant","type","brand","category"].forEach(id=>$(id).value="");statusFilter="all";selected.clear();render()}
function appendOptions(id,values){for(let value of [...new Set(values)].sort((a,b)=>a.localeCompare(b,"ja"))){const opt=document.createElement("option");opt.value=value;opt.textContent=value;$(id).append(opt)}}
appendOptions("brand",cards.map(c=>c.brand));appendOptions("type",cards.map(c=>c.type));appendOptions("category",cards.map(c=>c.category));
["search","series","rarity","variant","type","brand","category"].forEach(id=>$(id).addEventListener(id==="search"?"input":"change",render));
$("clearSearch").onclick=()=>{$("search").value="";render()};
$("moreFilters").onclick=()=>{advanced=!advanced;$("advanced").hidden=!advanced;$("moreFilters").setAttribute("aria-expanded",String(advanced))};
$("resetFilters").onclick=reset;$("emptyReset").onclick=reset;
document.querySelectorAll("[data-page]").forEach(b=>b.onclick=()=>setPage(b.dataset.page));
document.querySelectorAll("[data-scope]").forEach(b=>b.onclick=()=>{scope=b.dataset.scope;selected.clear();render()});
document.querySelectorAll("[data-filter]").forEach(b=>b.onclick=()=>{statusFilter=b.dataset.filter;page=statusFilter==="wanted"?"wishlist":"cards";render()});
document.querySelectorAll("[data-group-by]").forEach(b=>b.onclick=()=>{groupBy=b.dataset.groupBy;safeSet("at-group-by-v2",groupBy);render()});
$("layoutToggle").onclick=()=>{layout=layout==="grid"?"list":"grid";safeSet("at-layout",layout);render()};
$("batchToggle").onclick=()=>{batch=!batch;selected.clear();render()};
$("selectAll").onclick=()=>{visible.forEach(c=>selected.add(c.key));render()};
$("clearSelection").onclick=()=>{selected.clear();render()};
$("cardList").addEventListener("click",async e=>{
 let btn=e.target.closest("button[data-action]");if(!btn)return;
 let key=btn.closest("[data-key]").dataset.key,action=btn.dataset.action;
 if(action==="select"){selected.has(key)?selected.delete(key):selected.add(key);render();return}
 if(cloudBusy){toast("同期が完了してから操作してね");return}
 let state={...own(key)};if(action==="own")state.owned=!state.owned;else if(action==="want")state.wanted=!state.wanted;await changeStates([[key,state]]);
});
document.querySelectorAll("[data-batch]").forEach(b=>b.onclick=async()=>{
 if(!selected.size||cloudBusy)return;const action=b.dataset.batch,count=selected.size;
 if((action==="unown"||action==="unwant")&&!confirm(count+"件のチェックを外しますか？"))return;
 const changes=[...selected].map(key=>{let state={...own(key)};if(action==="own")state.owned=true;if(action==="unown")state.owned=false;if(action==="want")state.wanted=true;if(action==="unwant")state.wanted=false;return[key,state]});
 if(await changeStates(changes)){selected.clear();batch=false;render();toast(count+"件を更新しました")}
});
async function changeStates(changes){
 if(!changes.length)return true;
 if(!isShared()){for(let [key,value] of changes)local[key]=value;if(!safeSet("at-local-v1",local))toast("端末への保存に失敗しました");render();return true}
 if(!navigator.onLine){toast("共有中は通信が必要です");return false}
 cloudBusy=true;revision++;render();let ok=false;
 const capturedUser=user.id,capturedRoom=room.id;
 try{
  const rows=changes.map(([key,state])=>({room_id:capturedRoom,user_id:capturedUser,card_key:key,owned:!!state.owned,wanted:!!state.wanted}));
  const {error}=await client.from("at_card_states").upsert(rows,{onConflict:"room_id,user_id,card_key"});
  if(error)throw error;
  if(user?.id===capturedUser&&room?.id===capturedRoom){shared[capturedUser]??={};for(let [key,value] of changes)shared[capturedUser][key]=value;connected=true}
  ok=true;
 }catch(e){connected=false;toast("保存できませんでした。通信・設定を確認してね");console.warn(e)}
 finally{cloudBusy=false;render();renderShare()}
 if(ok)void refreshShared();return ok;
}
function renderShare(){
 const configured=!!(config.url&&config.key);
 $("connectionPanel").hidden=!!user;
 $("loginPanel").hidden=!configured||!!user;
 $("roomPanel").hidden=!user||!!room;
 $("joinedPanel").hidden=!isShared();$("accountPanel").hidden=!user;
 $("accountEmail").textContent=user?.email||"";
 if(isShared()){
  $("inviteCode").value=room.invite_code;
  $("memberList").innerHTML=members.map(m=>'<div class="member"><strong>'+h(m.display_name)+(m.user_id===user.id?"（自分）":"")+'</strong><span>'+cards.filter(c=>shared[m.user_id]?.[c.key]?.owned).length+' 種所持</span></div>').join("")+(members.length<2?'<p class="hint">相手の参加を待っています。</p>':'');
  $("importLocal").hidden=!Object.values(local).some(s=>s.owned||s.wanted);
  $("joinedPanel").querySelector(".live-tag").textContent=connected?"● 同期中":"○ 未接続";
 }
 setStatus()
}
function validateConfig(url,key){
 let u;try{u=new URL(url)}catch{return false}
 if(u.protocol!=="https:"||!u.hostname.endsWith(".supabase.co")||u.pathname!=="/")return false;
 if(key.startsWith("sb_publishable_"))return true;
 if(!key.startsWith("eyJ"))return false;
 try{return JSON.parse(atob(key.split(".")[1].replace(/-/g,"+").replace(/_/g,"/"))).role==="anon"}catch{return false}
}
$("projectUrl").value=config.url||"";$("publicKey").value=config.key||"";
$("configForm").onsubmit=async e=>{
 e.preventDefault();const url=$("projectUrl").value.trim().replace(/\/+$/,""),key=$("publicKey").value.trim();
 if(!validateConfig(url,key)){toast("Project URL と公開用キーを確認してね");return}
 config={url,key};safeSet("at-config-v1",config);toast("接続設定を保存しました");location.reload()
};
async function loadRoom(){
 if(!user||!client)return;
 const {data,error}=await client.from("at_members").select("room_id").eq("user_id",user.id).maybeSingle();
 if(error){toast("共有テーブルを確認してください。SQLの実行が必要かも");console.warn(error);return}
 if(!data){room=null;members=[];shared={};connected=false;render();renderShare();return}
 const res=await client.from("at_rooms").select("id,invite_code").eq("id",data.room_id).single();
 if(res.error){toast("ルームを読み込めませんでした");return}
 room=res.data;await refreshShared();startRealtime();
}
async function refreshShared(){
 if(!isShared()||syncing||cloudBusy)return;
 const id=room.id,uid=user.id,requestedRevision=revision;syncing=true;
 try{
  const [mr,sr]=await Promise.all([client.from("at_members").select("user_id,display_name").eq("room_id",id),client.from("at_card_states").select("user_id,card_key,owned,wanted").eq("room_id",id).limit(1000)]);
  if(mr.error||sr.error)throw (mr.error||sr.error);
  if(user?.id!==uid||room?.id!==id||cloudBusy||revision!==requestedRevision)return;
  members=mr.data||[];let fresh={};for(let row of sr.data||[]){fresh[row.user_id]??={};fresh[row.user_id][row.card_key]={owned:row.owned,wanted:row.wanted}}shared=fresh;connected=true;render();renderShare()
 }catch(e){connected=false;console.warn(e);setStatus();renderShare()}
 finally{syncing=false}
}
function stopRealtime(){clearInterval(poll);poll=null;if(channel&&client)client.removeChannel(channel);channel=null;connected=false}
function startRealtime(){
 stopRealtime();
 if(!room||!user)return;
 let id=room.id;
 channel=client.channel("at-room-"+id).on("postgres_changes",{event:"*",schema:"public",table:"at_card_states",filter:"room_id=eq."+id},()=>void refreshShared()).on("postgres_changes",{event:"*",schema:"public",table:"at_members",filter:"room_id=eq."+id},()=>void refreshShared()).subscribe();
 poll=setInterval(()=>{if(!document.hidden)void refreshShared()},8000);
 void refreshShared()
}
$("authForm").onsubmit=async e=>{
 e.preventDefault();if(!client){toast("接続設定・通信を確認してね");return}
 const action=e.submitter?.dataset.auth||"login",email=$("email").value.trim(),password=$("password").value;
 const buttons=[...$("authForm").querySelectorAll("button")];buttons.forEach(b=>b.disabled=true);
 try{
 let result=action==="signup"?await client.auth.signUp({email,password,options:{emailRedirectTo:location.href.split("#")[0]}}):await client.auth.signInWithPassword({email,password});
 if(result.error)throw result.error;
 $("password").value="";
 if(!result.data.session){toast("確認メールのリンクを開いてからログインしてね");return}
 user=result.data.session.user;await loadRoom();renderShare();toast(action==="signup"?"登録しました":"ログインしました")
 }catch(e){toast("ログイン・登録に失敗しました。メール・パスワード・接続を確認してね");console.warn(e)}
 finally{buttons.forEach(b=>b.disabled=false)}
};
$("roomForm").onsubmit=async e=>{
 e.preventDefault();if(!client||!user)return;let action=e.submitter?.dataset.room||"create",name=$("displayName").value.trim(),code=$("inviteInput").value.trim();
 if(!name){toast("表示名を入れてね");return}
 if(action==="join"&&!/^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i.test(code)){toast("招待コードを確認してね");return}
 const buttons=[...$("roomForm").querySelectorAll("button")];buttons.forEach(b=>b.disabled=true);
 try{
  const result=action==="create"?await client.rpc("at_create_room",{p_name:name}):await client.rpc("at_join_room",{p_name:name,p_code:code});
  if(result.error)throw result.error;await loadRoom();toast("共有ルームに参加しました")
 }catch(e){toast("ルーム作成・参加に失敗しました。コード・人数・SQL設定を確認してね");console.warn(e)}
 finally{buttons.forEach(b=>b.disabled=false)}
};
$("copyInvite").onclick=async()=>{try{await navigator.clipboard.writeText(room.invite_code);toast("招待コードをコピーしたよ")}catch{$("inviteCode").focus();$("inviteCode").select();toast("コードを選択しました。コピーしてね")}};
$("manualSync").onclick=async()=>{await refreshShared();toast(connected?"同期しました":"同期できませんでした")};
$("importLocal").onclick=async()=>{if(!confirm("この端末でチェックしたカードを自分の共有データへ追加します。既存チェックは消しません。"))return;const changes=Object.entries(local).filter(([key,s])=>byKey.has(key)&&(s.owned||s.wanted)).map(([key,s])=>[key,{owned:!!(s.owned||own(key).owned),wanted:!!(s.wanted||own(key).wanted)}]);if(await changeStates(changes))toast("端末のチェックを取り込みました")};
$("signOut").onclick=async()=>{if(!client)return;if(!confirm("ログアウトしますか？共有データはサーバーに残ります。"))return;try{const {error}=await client.auth.signOut();if(error)throw error;stopRealtime();user=null;room=null;members=[];shared={};scope="mine";render();renderShare();toast("ログアウトしました")}catch(e){toast("ログアウトできませんでした")}};
document.addEventListener("visibilitychange",()=>{if(!document.hidden)void refreshShared()});window.addEventListener("online",()=>void refreshShared());window.addEventListener("offline",()=>{connected=false;setStatus()});
async function boot(){
 render();renderShare();
 if(config.url&&config.key){
  if(!window.supabase){toast("共有ライブラリを読み込めません。ネット接続を確認してね");return}
  try{
   client=window.supabase.createClient(config.url,config.key,{auth:{persistSession:true,autoRefreshToken:true,detectSessionInUrl:true}});
   const {data,error}=await client.auth.getSession();if(error)throw error;user=data.session?.user||null;
   if(user)await loadRoom();renderShare();
   client.auth.onAuthStateChange((event,session)=>{
    if(event==="SIGNED_OUT"){stopRealtime();user=null;room=null;members=[];shared={};render();renderShare()}
    else if(session?.user&&!user){user=session.user;setTimeout(()=>void loadRoom().then(renderShare),0)}
   });
  }catch(e){console.warn(e);toast("共有設定を確認してください")}
 }
}
boot();if("serviceWorker"in navigator&&location.protocol.startsWith("http"))navigator.serviceWorker.register("./sw.js").catch(console.warn);
