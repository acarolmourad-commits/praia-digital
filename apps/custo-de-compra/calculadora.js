'use strict';
(function(root){
 const labels={valor:'preço de referência',itbi:'ITBI informado',escritura:'custo de escritura/instrumento',registro:'total de registro',banco:'tarifas bancárias',outros:'outros custos'};
 function calculate(values){
  const v={};for(const id of Object.keys(labels)){
   const raw=values[id],n=typeof raw==='number'?raw:(typeof raw==='string'&&raw.trim()!==''?Number(raw):NaN),min=id==='valor'?.01:0;
   if(!Number.isFinite(n)||n<min||n>1e9)return {error:`Informe ${labels[id]} entre ${id==='valor'?'R$ 0,01':'zero'} e R$ 1 bilhão. O campo não pode ficar vazio.`,field:id};v[id]=n;
  }
  const total=v.itbi+v.escritura+v.registro+v.banco+v.outros,ratio=total/v.valor*100;
  if(!Number.isFinite(total)||!Number.isFinite(ratio))return {error:'Não foi possível calcular valores finitos.',field:'valor'};
  return {total,ratio};
 }
 if(typeof module==='object'&&module.exports)module.exports={calculate};
 if(!root.document)return;
 const get=id=>root.document.getElementById(id),ids=Object.keys(labels);
 const errorId='erro';
 let describedField;
 function descriptions(field){return (field.getAttribute('aria-describedby')||'').split(/\s+/).filter(Boolean);}
 function clear(){
  get('res').hidden=true;get(errorId).hidden=true;get(errorId).textContent='';
  ids.forEach(id=>get(id).removeAttribute('aria-invalid'));
  if(describedField){
   const remaining=descriptions(describedField).filter(id=>id!==errorId);
   if(remaining.length)describedField.setAttribute('aria-describedby',remaining.join(' '));
   else describedField.removeAttribute('aria-describedby');
   describedField=undefined;
  }
 }
 ids.forEach(id=>{get(id).addEventListener('input',clear);get(id).addEventListener('change',clear);});
 function runCalculation(){
  clear();const r=calculate(Object.fromEntries(ids.map(id=>[id,get(id).value])));
  if(r.error){
   get(errorId).textContent=r.error;get(errorId).hidden=false;
   describedField=get(r.field);
   describedField.setAttribute('aria-invalid','true');
   describedField.setAttribute('aria-describedby',[...new Set([...descriptions(describedField),errorId])].join(' '));
   describedField.focus();
   return;
  }
  get('total').textContent=r.total.toLocaleString('pt-BR',{style:'currency',currency:'BRL'});
  get('pct').textContent=r.ratio.toLocaleString('pt-BR',{minimumFractionDigits:2,maximumFractionDigits:2})+'%';
  get('res').hidden=false;
 }
 function onFieldEnter(event){
  if(event.key!=='Enter'||event.target!==event.currentTarget||event.defaultPrevented||
     event.isComposing||event.keyCode===229||event.repeat||
     event.altKey||event.ctrlKey||event.metaKey||event.shiftKey)return;
  event.preventDefault();
  runCalculation();
 }
 const button=get('calcular');
 button.addEventListener('click',runCalculation);
 ids.forEach(id=>get(id).addEventListener('keydown',onFieldEnter));
 button.disabled=false;
 get('calculo-indisponivel').hidden=true;
})(typeof window==='undefined'?globalThis:window);
