// Prueba la demo en compu y celular, con un agente simulado (no llama a Claude).
// Uso: npm install && npx playwright install chromium && npm test
const {chromium}=require('playwright');const ok=(n,c)=>{console.log((c?'OK   ':'FALLA ')+n);if(!c)process.exitCode=1};
(async()=>{const b=await chromium.launch();const url=require('url').pathToFileURL(require('path').join(__dirname,'index.html')).href;
const mock=()=>{const by=(t,n)=>t.find(x=>x.name===n);window.claude={use:async n=>n!=='sample'?null:async(p,o)=>{window.__p=p;
 if(p.includes('agente interno')){if(p.endsWith('FALLA'))throw{code:'rate_limited'};
  await by(o.tools,'crear_contacto').execute({nombre:'Marta <b>Díaz</b>',fuente:'Instagram',valor:200000});
  await by(o.tools,'actualizar_contacto').execute({contacto:'taller rossi',etapa:'reunion'});
  await by(o.tools,'agendar').execute({texto:'Llamar',fecha:'2027-01-04T10:00',contacto:'Taller Rossi'});
  await by(o.tools,'crear_etapa').execute({nombre:'Perdido'});
  let e='';try{await by(o.tools,'actualizar_contacto').execute({contacto:'Nadie',etapa:'Reunión'})}catch(x){e=x.message}window.__e=e;
  return{text:'Listo, ya está.',truncated:false}}
 await by(o.tools,'pasar_a_persona').execute({motivo:'pide factura'});return{text:'Eso lo ve una persona del equipo.',truncated:false}}}};
for(const[n,vp]of[['pc',{width:1280,height:850}],['cel',{width:390,height:844}],['mini',{width:360,height:700}]]){
 const p=await b.newPage({viewport:vp});const er=[];p.on('pageerror',e=>er.push(e.message));p.on('console',m=>m.type()==='error'&&!/ERR_|Failed to load/.test(m.text())&&er.push(m.text()));await p.addInitScript(mock);await p.goto(url);await p.waitForSelector('.card');
 
 for(const v of['clientes','embudo','chats','agenda','seguimientos','negocio']){await p.click(`nav a[href="#${v}"]`);await p.waitForTimeout(80);const w=await p.evaluate(()=>document.documentElement.scrollWidth-innerWidth);ok(`${n} ${v} sin desborde (${w})`,w<=0)}
 if(n==='pc'){
  await p.click('nav a[href="#agenda"]');ok('seguimiento automático creado',(await p.textContent('#tasks')).includes('Hola Gimnasio')||(await p.textContent('#tasks')).includes('¿pudiste ver la propuesta'));
  const hr=await p.getAttribute('#tasks a.wa','href');ok('link WhatsApp '+hr.slice(0,40),/^https:\/\/wa\.me\/549351555\d+/.test(hr));
  
  await p.click('nav a[href="#embudo"]');const c0=await p.locator('.card').count();
  await p.fill('#ai','Agregá a Marta');await p.click('#ab');await p.waitForSelector('#ao li');
  ok('agente crea contacto',await p.locator('.card').count()===c0+1);ok('sin inyección HTML',await p.locator('.card h3 b').count()===0);ok('Perdido no altera el total: '+await p.textContent('#tot'),(await p.textContent('#tot')).includes('7 contactos'));ok('etapa nueva',await p.locator('.col').count()===5);
  ok('mueve a Reunión sin tilde',(await p.locator('.col').nth(1).textContent()).includes('Taller Rossi'));ok('error si no existe: '+await p.evaluate(()=>window.__e),(await p.evaluate(()=>window.__e)).includes('Nadie'));
  
  await p.click('#ao button');ok('deshacer todo junto',await p.locator('.card').count()===c0&&await p.locator('.col').count()===4);
  await p.fill('#ai','FALLA');await p.click('#ab');await p.waitForTimeout(100);ok('límite de uso avisado',(await p.textContent('#ao')).includes('límite'));
  await p.locator('.col').nth(0).locator('.card').first().dragTo(p.locator('.col').nth(2));ok('arrastrar tarjeta',(await p.locator('.col').nth(2).textContent()).includes('Carla'));
  await p.locator('[data-a=next]').first().click();await p.click('[data-a=new]');await p.fill('#f-n','Prueba Uno');await p.fill('#f-v','1000');await p.fill('#f-x0','Kiosco');await p.click('#lf button.p');ok('alta manual',(await p.textContent('#board')).includes('Prueba Uno'));
  await p.reload();await p.waitForSelector('.card');ok('se guarda al recargar',(await p.textContent('#board')).includes('Prueba Uno'));
  await p.fill('#q','rossi');ok('buscar',await p.locator('.card').count()===1);await p.fill('#q','');
  const nom=()=>p.evaluate(()=>document.querySelector('#sw').selectedOptions[0].textContent),W=()=>p.evaluate(()=>JSON.parse(localStorage.getItem('crm-demo-2')));
  await p.click('nav a[href="#clientes"]');await p.waitForFunction(()=>document.body.dataset.v==='clientes');ok('abonos sumados '+await p.textContent('#tot'),(await p.textContent('#tot')).includes('150.000'));
  await p.locator('.cl').nth(1).locator('button').click();await p.waitForTimeout(80);ok('entra a otro negocio',(await nom())==='Estética Alma'&&!(await p.textContent('#board')).includes('Prueba Uno'));
  await p.fill('#ai','x');await p.click('#ab');await p.waitForTimeout(150);const pr=await p.evaluate(()=>window.__p);ok('el agente solo ve el negocio abierto',pr.includes('Sofía Luna')&&!pr.includes('Prueba Uno')&&!pr.includes('Martín Acosta'));
  let w=await W();ok('los cambios quedan en ese negocio',w.esp[1].leads.some(l=>l.nombre.startsWith('Marta'))&&!w.esp[0].leads.some(l=>l.nombre.startsWith('Marta')));
  await p.click('nav a[href="#clientes"]');await p.waitForFunction(()=>document.body.dataset.v==='clientes');await p.fill('#nn','Spa <i>Río</i>');await p.selectOption('#np',{label:'Copia de Estética Alma'});await p.fill('#na','50000');await p.click('#nf button.p');w=await W();const n=w.esp[3];
  ok('copia sin precios ajenos',n.info==='');ok('copia sin contactos',n.leads.length===0&&n.tareas.length===0&&n.etapas.length===w.esp[1].etapas.length&&n.reglas.length===1&&n.etapas.some(e=>e.id===n.reglas[0].etapa)&&!w.esp[1].etapas.some(e=>e.id===n.etapas[0].id));
  ok('nombre sin HTML',await p.locator('.cl h2 i').count()===0);ok('abono actualizado',(await p.textContent('#tot')).includes('200.000'));
  await p.fill('#nn','Vacía');await p.selectOption('#np','p:inmo');await p.uncheck('#nx');await p.click('#nf button.p');w=await W();ok('plantilla vacía',w.esp[4].leads.length===0&&w.esp[4].etapas.length===4);
  await p.selectOption('#sw',{index:4},{force:true}).catch(()=>{});await p.locator('.cl').nth(4).locator('button').click();await p.click('nav a[href="#negocio"]');await p.click('#dw');await p.waitForTimeout(80);w=await W();ok('quitar negocio',w.esp.length===4);await p.click('nav a[href="#negocio"]');await p.click('#v-negocio .undo');w=await W();ok('deshacer quitar',w.esp.length===5);
  await p.selectOption('#sw',{index:0});ok('selector vuelve',(await nom())==='Agencia Norte');}
 await p.click('nav a[href="#chats"]');await p.locator('#clist button').first().click();await p.fill('#ci','¿Me hacen factura A?');await p.click('#cb');await p.waitForTimeout(150);
 ok(n+' chat: contesta y frena',(await p.textContent('#msgs')).includes('El agente frenó: pide factura'));ok(n+' sin errores '+er.join('|'),!er.length);await p.close()}
const p=await b.newPage({viewport:{width:390,height:844},colorScheme:'dark'});await p.goto(url);await p.waitForSelector('.card');await p.fill('#ai','hola');await p.click('#ab');await p.waitForTimeout(200);ok('sin Claude avisa',(await p.textContent('#ao')).includes('cuenta de Claude'));await b.close()})();
