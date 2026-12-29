"use strict";
// Outfit additions are separate from existing ownership and play records.
// Cloud sharing requires the optional SQL migration in WARDROBE_SETUP.sql.
const OUTFIT_SLOTS=[['top','トップス'],['bottom','ボトムス'],['shoes','シューズ'],['accessory','アクセサリー'],['full','フルコーデ']];
const SLOT_CATS={top:['トップス','トップス&ボトムス'],bottom:['ボトムス'],shoes:['シューズ'],accessory:['アクセサリー'],full:['フルコーデ']};
let editingCatalogSource=null,editorKind='outfit',outfitTab='catalog',creationRows=[],creationIdentity='',creationBusy=false,creationCloudReady=false,editingOutfit=null,creationLastLoad=0;
const creationStorageKey=()=> 'at-wardrobe-local-v1';
function localCreations(){return safeGet(creationStorageKey(),[])}
function imageForOutfit(c){return c?cardImageUrl(c):null}
function cardMini(c){if(!c)return '';const url=imageForOutfit(c);return url?'<img src="'+h(url)+'" alt="'+h(c.name)+'" loading="lazy" onerror="this.replaceWith(Object.assign(document.createElement(\'span\'),{className:\'mini-missing\',textContent:\'画像なし\'}))">':'<span class="mini-missing">PARALLEL</span>'}
function wardrobeIdentity(){return isShared()?room.id+'/'+user.id:'local'}
function creationError(e){console.warn('Wardrobe:',e);toast('コーデの共有設定を確認してね。SQLの実行が必要かも')}
async function refreshCreations(force=false){
 const identity=wardrobeIdentity();
 if(creationBusy||!force&&identity===creationIdentity&&Date.now()-creationLastLoad<10000){renderWardrobe();return}
 creationIdentity=identity;creationLastLoad=Date.now();
 if(!isShared()){creationCloudReady=false;creationRows=localCreations();renderWardrobe();return}
 try{
  const rid=room.id;
  const {data,error}=await client.from('at_creations').select('id,room_id,owner_id,kind,payload,created_at').eq('room_id',rid).order('created_at',{ascending:false}).limit(1000);
  if(error)throw error;
  if(wardrobeIdentity()!==identity)return;
  creationRows=data||[];creationCloudReady=true;
 }catch(e){creationCloudReady=false;creationRows=[];console.warn('Wardrobe table not ready',e)}
 renderWardrobe();
}
async function saveCreation(kind,payload,id){
 if(creationBusy)return false;
 if(isShared()&&!creationCloudReady){toast('共有コーデ用のSQLを先に設定してね');return false}
 creationBusy=true;
 try{
  if(isShared()){
   const row={room_id:room.id,owner_id:user.id,kind,payload};
   if(id)row.id=id;
   const {error}=await client.from('at_creations').upsert(row,{onConflict:'id'});if(error)throw error;
  }else{
   let rows=localCreations();const row={id:id||newAlbumId(),owner_id:'local',kind,payload,created_at:new Date().toISOString()};
   rows=id?rows.map(r=>r.id===id?row:r):[row,...rows];
   if(!safeSet(creationStorageKey(),rows))throw new Error('local save failed');
  }
  creationLastLoad=0;await refreshCreations(true);toast('保存したよ ♡');return true;
 }catch(e){creationError(e);return false}finally{creationBusy=false}
}
async function deleteCreation(id){
 const row=creationRows.find(r=>r.id===id);if(!row)return;
 if(isShared()&&row.owner_id!==user.id){toast('相手が作ったものは削除できません');return}
 if(!confirm('この登録を削除しますか？'))return;
 try{
  if(isShared()){const {error}=await client.from('at_creations').delete().eq('id',id).eq('owner_id',user.id);if(error)throw error}
  else if(!safeSet(creationStorageKey(),localCreations().filter(r=>r.id!==id)))throw new Error('local save failed');
  creationLastLoad=0;await refreshCreations(true);toast('削除したよ');
 }catch(e){creationError(e)}
}
function favoriteKeys(){return new Set(creationRows.filter(r=>r.kind==='favorite').map(r=>r.payload?.key).filter(Boolean))}
function renderCreationHearts(){
 const fav=favoriteKeys();document.querySelectorAll('[data-fav-key]').forEach(b=>{const on=fav.has(b.dataset.favKey);b.classList.toggle('on',on);b.textContent=on?'♥ お気に入り済み':'☆ お気に入り';b.setAttribute('aria-pressed',String(on))});
}
async function toggleFavorite(key){
 if(!byKey.has(key))return;
 const found=creationRows.find(r=>r.kind==='favorite'&&r.payload?.key===key);
 if(found){if(isShared()&&found.owner_id!==user.id){toast('相手のお気に入りは解除できません');return}await deleteFavorite(found.id)}
 else await saveCreation('favorite',{key});
}
async function deleteFavorite(id){
 try{
  if(isShared()){if(!creationCloudReady)return;const {error}=await client.from('at_creations').delete().eq('id',id).eq('owner_id',user.id);if(error)throw error}
  else if(!safeSet(creationStorageKey(),localCreations().filter(r=>r.id!==id)))throw new Error('save failed');
  creationLastLoad=0;await refreshCreations(true);
 }catch(e){creationError(e)}
}
document.getElementById('cardList').addEventListener('click',e=>{const b=e.target.closest('[data-fav-key]');if(b){e.preventDefault();void toggleFavorite(b.dataset.favKey)}});
// Heuristic: a common name stem and brand/series are grouped. These are suggestions, not an official set list.
function outfitStem(name){return name.replace(/(キャミソール|ワンショルダー|トップス|スカート|パンプス|シューズ|サンダル|ブーツ|カチューシャ|ヘアアクセ|アクセサリー|アクセ|ボレロ|パニエ|リボン|ベスト|ドレス|ワンピース|ワンピ|ミュール|ショートパンツ|パーカー|ティアラ|スニーカー|コサージュ|シャツ|カーデ|ジャケット|ヘアバンド|ベレー帽|帽子|バレエシューズ)$/,'')}
function catalogOutfits(){
 const groups=new Map();
 for(const c of cards){if(c.variant==='パラレル')continue;const stem=outfitStem(c.name);if(stem.length<3)continue;const k=group(c)+'|'+c.brand+'|'+stem;let g=groups.get(k);if(!g){g={name:stem,brand:c.brand,series:group(c),cards:[]};groups.set(k,g)}g.cards.push(c)}
 return [...groups.values()].filter(g=>g.cards.length>=2).sort((a,b)=>a.series.localeCompare(b.series)||a.name.localeCompare(b.name,'ja'));
}
const suggestedOutfits=catalogOutfits();
// Stable identifier for a suggested set, shared by both members.
const catalogSource=g=>g.series+'|'+g.brand+'|'+g.name;
const catalogOverride=g=>creationRows.find(r=>r.kind==='catalog'&&r.payload?.source===catalogSource(g));
const slotFromCategory=c=>OUTFIT_SLOTS.find(([slot])=>SLOT_CATS[slot].includes(c.category))?.[0];
function suggestedSlots(g){const slots={};for(const c of g.cards){const slot=slotFromCategory(c);if(slot&&!slots[slot])slots[slot]=c.key}return slots}

function renderOutfitTiles(items,mode){
 if(!items.length)return '<div class="outfit-empty">まだ登録がないよ ✧<br>好きなカードでコーデを作ってみよう！</div>';
 return items.map(item=>{
  const row=mode==='catalog'?null:item;
  const override=mode==='catalog'?catalogOverride(item):null;
  const cardSet=mode==='catalog'?(override?Object.values(override.payload.slots||{}).map(k=>byKey.get(k)).filter(Boolean):item.cards):(mode==='favorites'?[byKey.get(item.payload.key)].filter(Boolean):Object.values(item.payload.slots||{}).map(k=>byKey.get(k)).filter(Boolean));
  const title=mode==='catalog'?item.name:mode==='favorites'?cardSet[0]?.name||'カード':item.payload.name||'マイコーデ';
  const subtitle=mode==='catalog'?item.brand+' · '+item.series+(override?' · ✧ ふたりで補完済み':' · 自動候補'):mode==='favorites'?'お気に入りカード':mode==='manual'?'✧ 手動登録 · '+(isShared()?(members.find(m=>m.user_id===row.owner_id)?.display_name||'ふたり'):'この端末'):(isShared()?(members.find(m=>m.user_id===row.owner_id)?.display_name||'ふたりのコーデ'):'この端末');
  const btn=mode==='catalog'?'<button class="button secondary" data-complete-catalog="'+h(suggestedOutfits.indexOf(item))+'">'+(override?'補完したコーデを見る・編集':'不足パーツを追加・補完')+'</button><button class="button secondary" data-use-catalog="'+h(suggestedOutfits.indexOf(item))+'">マイコーデに使う</button>':mode==='favorites'?'<button class="button secondary" data-fav-key="'+h(item.payload.key)+'">♥ お気に入り</button>':'<button class="button secondary" data-edit-outfit="'+h(row.id)+'">'+(mode==='manual'?'図鑑の登録を見る・編集':'コーデを見る・編集')+'</button>';
  const deleteBtn=(mode==='mine'||mode==='manual')&&(!isShared()||row.owner_id===user.id)?'<button class="button secondary" data-delete-outfit="'+h(row.id)+'">削除</button>':'';
  return '<article class="outfit-card"><div class="outfit-mini">'+cardSet.slice(0,6).map(cardMini).join('')+'</div><h3>'+h(title)+'</h3><small>'+h(subtitle)+'</small><div class="outfit-actions">'+btn+deleteBtn+'</div></article>';
 }).join('');
}
function renderWardrobe(){
 const active=page==='outfits';
 if(!active){renderCreationHearts();return}
 document.querySelectorAll('[data-outfit-tab]').forEach(b=>b.classList.toggle('active',b.dataset.outfitTab===outfitTab));
 $('outfitCatalogPanel').hidden=outfitTab!=='catalog';$('outfitMinePanel').hidden=outfitTab!=='mine';$('outfitFavoritesPanel').hidden=outfitTab!=='favorites';
 $('creationSyncNote').textContent=isShared()?(creationCloudReady?'✧ このコーデとお気に入りはふたりで共有中':'⚠ 共有用SQLが未設定です。WARDROBE_SETUP.sql を実行してね。'):'✧ この端末に保存中。ふたりで共有するには共有ルームへの参加が必要です。';
 const q=normalize($('outfitSearch').value);
 $('outfitCatalog').innerHTML=renderOutfitTiles(suggestedOutfits.filter(g=>!q||normalize(g.name+' '+g.brand+' '+g.series).includes(q)),'catalog');
 $('manualCatalog').innerHTML=renderOutfitTiles(creationRows.filter(r=>r.kind==='catalog'&&!r.payload?.source&&(!q||normalize(r.payload?.name+' '+Object.values(r.payload?.slots||{}).map(k=>byKey.get(k)?.name||'').join(' ')).includes(q))),'manual');
 $('savedOutfits').innerHTML=renderOutfitTiles(creationRows.filter(r=>r.kind==='outfit'),'mine');
 $('favoriteCards').innerHTML=renderOutfitTiles(creationRows.filter(r=>r.kind==='favorite'&&byKey.has(r.payload?.key)),'favorites');
 renderCreationHearts();
}
function openOutfitEditor(row,seed,kind='outfit',source=null){
 editorKind=row?.kind||kind;editingOutfit=row||null;editingCatalogSource=source||row?.payload?.source||null;const slots=row?.payload?.slots||seed||{};
 $('outfitEditorTitle').textContent=editorKind==='catalog'?(row?'図鑑の登録を編集':'図鑑にコーデを追加'):(row?'マイコーデを編集':'新しいマイコーデ');
 $('outfitPhotoField').hidden=editorKind==='catalog';
 $('outfitEditorHint').textContent=editorKind==='catalog'?'カードを選ぶと公式画像が自動で表示されます。登録後はふたりの図鑑に載るよ。':'カードを選ぶと画像が自動で表示されます。';
 $('outfitName').value=row?.payload?.name||'';
 $('outfitSlots').innerHTML=OUTFIT_SLOTS.map(([slot,label])=>{
  const options=cards.filter(c=>SLOT_CATS[slot].includes(c.category));
  return '<label>'+h(label)+'<select data-outfit-slot="'+slot+'"><option value="">選択なし</option>'+options.map(c=>'<option value="'+h(c.key)+'"'+(slots[slot]===c.key?' selected':'')+'>'+h(c.id+' '+c.name+(c.variant==='パラレル'?' ✧':''))+'</option>').join('')+'</select></label>';
 }).join('');
 $('outfitPhoto').innerHTML='<option value="">写真なし</option>'+albumRows.map((r,i)=>'<option value="'+h(r.path)+'"'+(row?.payload?.photo===r.path?' selected':'')+'>写真 '+(i+1)+' · '+h(albumDate(r))+' · '+h(albumOwner(r))+'</option>').join('');
 $('outfitEditor').hidden=false;outfitTab=editorKind==='catalog'?'catalog':'mine';renderWardrobe();renderSelectedOutfitPreview();$('outfitEditor').scrollIntoView({behavior:'smooth',block:'start'});
 if(editorKind!=='catalog'&&isShared()&&!albumRows.length){void loadPhotosForEditor()}
}
async function loadPhotosForEditor(){
 try{
  const uids=[...new Set([user.id,...members.map(m=>m.user_id)])];const lists=await Promise.all(uids.map(uid=>listAlbumMember(uid,room.id)));
  albumRows=lists.flat().sort((a,b)=>String(b.created_at).localeCompare(String(a.created_at)));
  const old=$('outfitPhoto').value;
  $('outfitPhoto').innerHTML='<option value="">写真なし</option>'+albumRows.map((r,i)=>'<option value="'+h(r.path)+'"'+(old===r.path?' selected':'')+'>写真 '+(i+1)+' · '+h(albumDate(r))+' · '+h(albumOwner(r))+'</option>').join('');
 }catch(e){console.warn('Album picker unavailable',e)}
}
$('outfitSearch').addEventListener('input',renderWardrobe);
document.querySelectorAll('[data-outfit-tab]').forEach(b=>b.onclick=()=>{outfitTab=b.dataset.outfitTab;$('outfitEditor').hidden=true;renderWardrobe()});
$('newOutfit').onclick=()=>openOutfitEditor(null,null);
$('newCatalogOutfit').onclick=()=>openOutfitEditor(null,null,'catalog');
function renderSelectedOutfitPreview(){
 const selected=[...$('outfitSlots').querySelectorAll('[data-outfit-slot]')].map(el=>byKey.get(el.value)).filter(Boolean);
 $('outfitImagePreview').innerHTML=selected.length?selected.map(cardMini).join(''):'<span class="outfit-preview-empty">カードを選ぶと画像がここに表示されるよ ✧</span>';
}
$('outfitSlots').addEventListener('change',renderSelectedOutfitPreview);
$('outfitCancel').onclick=()=>{$('outfitEditor').hidden=true};
$('outfitSave').onclick=async()=>{
 const name=$('outfitName').value.trim();if(!name){toast('コーデ名を入れてね');return}
 const slots={};$('outfitSlots').querySelectorAll('[data-outfit-slot]').forEach(el=>{if(el.value&&byKey.has(el.value))slots[el.dataset.outfitSlot]=el.value});
 if(!Object.keys(slots).length){toast('カードを1枚以上選んでね');return}
 if(editingOutfit&&isShared()&&editingOutfit.owner_id!==user.id){toast('相手のコーデは編集できません');return}
 if(await saveCreation(editorKind,{name,slots,source:editorKind==='catalog'?editingCatalogSource:null,photo:editorKind==='catalog'?null:($('outfitPhoto').value||null)},editingOutfit?.id)){$('outfitEditor').hidden=true}
};
$('outfitsPage').addEventListener('click',e=>{
 const complete=e.target.closest('[data-complete-catalog]');
 if(complete){const g=suggestedOutfits[Number(complete.dataset.completeCatalog)];if(!g)return;
  const existing=catalogOverride(g);
  if(existing&&isShared()&&existing.owner_id!==user.id){toast('この補完は相手が登録したものだよ。編集は登録者ができます');return}
  openOutfitEditor(existing||null,existing?null:suggestedSlots(g),'catalog',catalogSource(g));
  if(!existing)$('outfitName').value=g.name;
  return;
 }

 const use=e.target.closest('[data-use-catalog]');if(use){const g=suggestedOutfits[Number(use.dataset.useCatalog)];if(!g)return;const slots={};for(const c of g.cards){const slot=OUTFIT_SLOTS.find(([k])=>SLOT_CATS[k].includes(c.category))?.[0];if(slot&&!slots[slot])slots[slot]=c.key}openOutfitEditor(null,slots);$('outfitName').value=g.name;return}
 const edit=e.target.closest('[data-edit-outfit]');if(edit){const row=creationRows.find(r=>r.id===edit.dataset.editOutfit);if(row)openOutfitEditor(row);return}
 const del=e.target.closest('[data-delete-outfit]');if(del)void deleteCreation(del.dataset.deleteOutfit);
 const fav=e.target.closest('[data-fav-key]');if(fav)void toggleFavorite(fav.dataset.favKey);
});
// Initialize without changing existing ownership, albums, or auth.
void refreshCreations();
