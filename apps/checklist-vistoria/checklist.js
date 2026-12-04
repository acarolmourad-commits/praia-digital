'use strict';
(function(root){
const GROUPS = [
  {nome:'🌊 Maresia & Umidade (crítico no litoral)', items:[
    'Esquadrias sem corrosão (alumínio/anodizado)','Ferragens e dobradiças sem ferrugem','Ar-condicionado com serpentina protegida','Pintura/revestimento sem bolhas de umidade','Sem cheiro de mofo em armários e cantos','Balcão/guarda-corpo com altura ≥1,10 m e fixação firme (NBR 14.718)']},
  {nome:'🏗️ Estrutura & Construção', items:[
    'Sem trincas estruturais em paredes/teto','Piso nivelado, sem partes ocas','Telhado/laje sem infiltração','Impermeabilização de banheiros OK','Elétrica: disjuntores e tomadas funcionando','Fachada sem sinais de corrosão de armaduras (manchas alaranjadas)']},
  {nome:'🚿 Hidráulica', items:[
    'Pressão de água boa em todos os pontos','Sem vazamentos visíveis (torneiras, sifões)','Esgoto sem retorno de odor','Aquecimento (boiler/solar) funcionando']},
  {nome:'📄 Documentação', items:[
    'Matrícula atualizada sem ônus','IPTU quitado','Habite-se / averbação da construção','Condomínio: atas e inadimplência OK','Nada consta na prefeitura (regularização)','Laudo de inspeção predial do condomínio disponível e em dia']},
  {nome:'📍 Entorno', items:[
    'Distância real da praia conferida','Rua/entorno sem alagamento em chuva','Comércio e serviços próximos','Vagas de garagem conforme anúncio']}
];
const KEY='pd-vistoria-v1';
const ALLOWED=new Set(GROUPS.flatMap((g,gi)=>g.items.map((_,ii)=>gi+'_'+ii)));
function createStore(access){
 let state=Object.create(null),session=false,status='As marcações serão salvas neste navegador se o armazenamento estiver disponível.';
 try{
  const raw=access().getItem(KEY);
  if(raw!==null){
   let parsed;
   try{parsed=JSON.parse(raw);}catch{session=true;}
   if(!session){
    if(parsed===null||typeof parsed!=='object'||Array.isArray(parsed))session=true;
    else for(const [key,value] of Object.entries(parsed)){
     if(ALLOWED.has(key)&&(value==='ok'||value==='bad'))state[key]=value;
     else session=true;
    }
   }
   status=session?'Modo sessão: há dados armazenados inválidos ou desconhecidos. Somente marcações válidas foram recuperadas. O conteúdo original não será sobrescrito; novas alterações ficam apenas nesta página. Use Recomeçar para autorizar sua remoção.':'Marcações anteriores recuperadas deste navegador.';
  }
 }catch{session=true;status='Modo sessão: não foi possível ler o armazenamento. Alterações ficam apenas nesta página e podem se perder ao recarregar.';}
 function snapshot(){return {state:{...state},session,status,total:ALLOWED.size};}
 function mark(key,value){
  if(!ALLOWED.has(key)||!['ok','bad'].includes(value))return snapshot();
  if(state[key]===value)delete state[key];else state[key]=value;
  if(!session){try{access().setItem(KEY,JSON.stringify(state));status='Marcações salvas neste navegador. Não há sincronização com outros dispositivos.';}
   catch{session=true;status='Modo sessão: não foi possível salvar esta alteração. As marcações atuais ficam apenas nesta página; dados anteriores podem reaparecer ao recarregar.';}}
  return snapshot();
 }
 function reset(){
  state=Object.create(null);
  try{access().removeItem(KEY);session=false;status='Marcações removidas deste navegador. O registro foi reiniciado.';}
  catch{session=true;status='Modo sessão: o registro foi limpo apenas nesta página. Não foi possível remover dados armazenados; eles podem reaparecer ao recarregar.';}
  return snapshot();
 }
 return {snapshot,mark,reset};
}
if(typeof module==='object'&&module.exports)module.exports={createStore,KEY,GROUPS};
if(!root.document)return;
const store=createStore(()=>root.localStorage),get=id=>root.document.getElementById(id);
let copyAttempt = 0;
function render(){
 const focusedId=root.document.activeElement?.id;
 const {state,total,status}=store.snapshot();
 const done=Object.keys(state).length,ok=Object.values(state).filter(v=>v==='ok').length,pct=Math.round(done/total*100);
 const remaining = total - done;
 const problemLinks = [];
 get('groups').innerHTML=GROUPS.map((g,gi)=>`<div class="card"><h2>${g.nome}</h2>${g.items.map((t,ii)=>{
  const key=gi+'_'+ii,value=state[key];
  if (value === 'bad') {
    problemLinks.push(`<li><a href="#vistoria-${key}-bad">${t}</a></li>`);
  }
  return `<div class="item ${value==='ok'?'ok':value==='bad'?'bad':''}"><span id="item-${key}" style="flex:1">${t}</span><div class="opts"><button type="button" id="vistoria-${key}-ok" aria-labelledby="vistoria-${key}-ok item-${key}" aria-pressed="${value==='ok'}" onclick="mark('${key}','ok')">✓ OK</button><button type="button" id="vistoria-${key}-bad" aria-labelledby="vistoria-${key}-bad item-${key}" aria-pressed="${value==='bad'}" onclick="mark('${key}','bad')">✗ Problema</button></div></div>`;
 }).join('')}</div>`).join('');
 // A visitor may still have the previous HTML cached during deployment.
 const list = get('visit-problems-list'), empty = get('visit-problems-empty');
 if (list && empty) {
  list.innerHTML = problemLinks.join('');
  empty.hidden = problemLinks.length > 0;
  if (!empty.hidden) {
   if (done === 0) empty.textContent = 'Nenhum item foi marcado. A conferência ainda não começou.';
   else if (remaining > 0) empty.textContent = `Nenhum item marcado como problema. Há ${remaining} ${remaining === 1 ? 'item sem marcação' : 'itens sem marcação'}.`;
   else empty.textContent = 'Todos os itens foram registrados e nenhum foi marcado como problema. Isso não equivale a laudo ou aprovação.';
  }
 }
 const copy = get('visit-copy');
 if (copy) {
   copyAttempt++;
   copy.removeAttribute('aria-disabled');
   copy.hidden = problemLinks.length === 0;
   get('visit-copy-status').textContent = '';
   get('visit-copy-manual').hidden = true;
   get('visit-copy-text').value = '';
 }
 const resume = get('visit-next');
 if (resume) {
   const next = [...ALLOWED].find(key => !state[key]);
   resume.hidden = next === undefined;
   if (next !== undefined) resume.href = '#vistoria-' + next + '-ok';
   else resume.removeAttribute('href');
 }
 get('bar').style.width=pct+'%';get('score').textContent=pct+'%';get('score').style.color='#0369a1';
 get('verdict').textContent=`${done}/${total} itens registrados: ${ok} marcados OK, ${done-ok} com problema e ${total-done} sem marcação. Não é avaliação de segurança.`;
 get('storage-status').textContent=status;
 // Replacing the groups detaches the active control. Restore only its equivalent.
 if(focusedId?.startsWith('vistoria-'))get(focusedId)?.focus({preventScroll:true});
}
get('visit-copy')?.addEventListener('click', async event => {
 const button = event.currentTarget;
 if (button.getAttribute('aria-disabled') === 'true') return;
 const labels = Array.from(get('visit-problems-list').querySelectorAll('a'), link => link.textContent);
 if (!labels.length) return;
 const attempt = ++copyAttempt;
 const text = ['Itens a conferir na vistoria', ...labels.map(label => '• ' + label)].join('\n');
 const field = get('visit-copy-text'), manual = get('visit-copy-manual'), status = get('visit-copy-status');
 field.value = text;
 manual.hidden = true;
 button.setAttribute('aria-disabled', 'true');
 status.textContent = 'Copiando itens a conferir…';
 try {
   await root.navigator.clipboard.writeText(text);
   if (attempt === copyAttempt) status.textContent = 'Itens copiados. Cole no relatório e acrescente o que observou.';
 } catch {
   if (attempt !== copyAttempt) return;
   manual.hidden = false;
   if (root.document.activeElement === button) {
     field.focus();
     field.select();
     status.textContent = 'Texto selecionado. Use o comando Copiar do dispositivo.';
   } else {
     status.textContent = 'Não foi possível copiar automaticamente. Volte ao campo “Itens para copiar” para copiar manualmente.';
   }
 } finally {
   if (attempt === copyAttempt) button.removeAttribute('aria-disabled');
 }
});
root.mark=(key,value)=>{store.mark(key,value);render();};
root.resetAll=()=>{if(root.confirm('Limpar todas as marcações desta página e remover o registro salvo neste navegador, inclusive dados inválidos? Esta ação não pode ser desfeita.')){store.reset();render();}};
render();
// Do not advertise an empty PDF or an inert reset while the checklist is unavailable.
for (const id of ['visit-print', 'reset']) {
 const action=get(id);
 if (action) action.disabled=false;
}
const startup=get('visit-startup');
if (startup) startup.hidden=true;
})(typeof window==='undefined'?globalThis:window);
