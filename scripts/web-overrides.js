/* ===================== Versión web (app principal en Vercel) =====================
   Los datos de A2 llegan de /api/leads/copia (los envía el programa del servidor de la tienda).
   La gestión se guarda en /api/leads/gestion con el nombre de quien inició sesión.
   Estas funciones reemplazan a las de la versión de Claude con el mismo nombre. */
GKEY='dgx_web_gestion_v1';
function getMcp(){return Promise.resolve(null)}
function getDb(){return Promise.resolve(null)}
function getUser(){return Promise.resolve(null)}
function getDl(){return Promise.resolve(null)}
async function nombres(ids){ids.forEach(function(x){if(x)NOMS[x]=x});return NOMS}
var COPIA_ID=0, GULT='', GPOLL=null;
async function api(url,opt){
  var r=await fetch(url,Object.assign({cache:'no-store'},opt||{}));
  if(r.status===401){location.href='/login?volver=/leads';throw new Error('Inicia sesión')}
  var j=await r.json().catch(function(){return {}});
  if(!r.ok||j.error)throw new Error(j.error||('Error '+r.status));return j}
async function leerCopia(avance){if(avance)avance(0,1);
  var j=await api('/api/leads/copia'+(COPIA_ID?'?tengo='+COPIA_ID:''));
  if(j.vacia)return null;if(j.igual)return 'igual';
  var o=JSON.parse(j.enc==='gz'?await unB64(j.datos):j.datos);COPIA_ID=j.id;o.at=o.at||j.at;return o}
async function guardarCopia(){}
async function sinDatos(cerr){if(cerr)return String(cerr.message||cerr);
  return 'Todavía no llegan los datos de A2. El programa del servidor de la tienda los envía solo; si pasa más de una hora, avísale al administrador.'}
async function gTraer(){
  var j=await api('/api/leads/gestion'+(GULT?'?desde='+encodeURIComponent(GULT):''));
  Object.keys(j.gestion).forEach(function(k){var g=j.gestion[k];GES[k]=g;if(g.en&&g.en>GULT)GULT=g.en});
  if(j.yo&&$('yo'))$('yo').textContent=j.yo.nombre;
  gCache();if($('app').style.display!=='none'&&Object.keys(j.gestion).length)render()}
async function gNube(){if(GSUB)return;GSUB=true;GDB=true;
  try{await gTraer()}catch(e){GERR='No se pudo leer la gestión del equipo: '+e.message;pintaEstado()}
  GPOLL=setInterval(function(){if(!document.hidden)gTraer().catch(function(){})},45000);
  document.addEventListener('visibilitychange',function(){if(!document.hidden)gTraer().catch(function(){})})}
function gEscribir(){}
function gSet(cli,g){GES[cli]=g;gCache();
  api('/api/leads/gestion',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({cli:cli,e:g.e||'',n:g.n||''})})
   .then(function(j){GES[cli]=j.g;if(j.g.en>GULT)GULT=j.g.en;gCache();if(GERR){GERR='';pintaEstado()}})
   .catch(function(e){GERR='No se guardó la gestión: '+e.message+'. Revisa tu conexión y vuelve a marcarla.';pintaEstado()})}
function pintaEstado(){if($('app').style.display==='none')return;
  $('stamp').textContent=N(D.length)+' clientes con compra · datos de A2 del '+fdt(new Date(SNAP.at));
  var dias=SNAP.at?(Date.now()-new Date(SNAP.at))/864e5:0;
  var av=dias>=1.5?'Los datos de A2 tienen '+Math.floor(dias)+' días: revisa que el programa del servidor de la tienda esté enviando.':'';
  $('aviso').textContent=av;$('aviso').style.display=av?'':'none';
  $('avisoG').textContent=GERR;$('avisoG').style.display=GERR?'':'none';
  $('bRef').textContent='Actualizar'}
async function actualizar(){var b=$('bRef');if(b.disabled)return;b.disabled=true;b.textContent='Actualizando…';
  try{var c=await leerCopia();if(c&&c!=='igual'){aplicarCopia(c);render();refrescarVistas()}await gTraer();GERR=''}
  catch(e){GERR=e.message}
  b.disabled=false;pintaEstado()}
async function descargar(nombre,rs,btn){var orig=btn.getAttribute('data-t')||btn.textContent;btn.setAttribute('data-t',orig);
  var fin=function(t){btn.textContent=t;setTimeout(function(){btn.textContent=orig},2500)};
  if(rs.length<2){fin('No hay filas para descargar');return}
  var a=document.createElement('a');a.href=URL.createObjectURL(new Blob(['﻿'+csvTxt(rs)],{type:'text/csv;charset=utf-8'}));a.download=nombre;
  document.body.appendChild(a);a.click();setTimeout(function(){URL.revokeObjectURL(a.href);a.remove()},1500);fin('Descargado')}
