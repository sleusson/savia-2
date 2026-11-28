'use client';
import { useEffect, useRef, useState, useMemo } from 'react';
import type { MqttClient } from 'mqtt';
import Chart, { Sparkline } from './chart';
import CloudTelemetry from './cloud-telemetry';
import WeatherSection from './weather-section';
import CameraSection from './camera-section';
import MotionTelemetry from './motion-telemetry';
import EnvironmentInference from './environment-inference';
import { visionVentilationDecision } from '../lib/vision-ventilation';
import type { VisionResult } from '../lib/vision-result';
import type { PlantHealth } from '../lib/plant-health';
import { TemperatureAlertMonitor, HumidityAlertMonitor, isRecentTemperatureReading, isRecentHumidityReading, temperatureAlertMessage, humidityAlertMessage, type TemperatureAlert, type HumidityAlert } from '../lib/temperature-alert';
import { readRecords, saveRecords } from '../lib/browser-records';
import { Thermometer, Droplets, Fan, Radio, Download, RotateCcw, Activity, Wifi, WifiOff, Check, ArrowUpRight, Database, FlaskConical, CircleAlert, ArrowRight, Power, HelpCircle, X, ShieldCheck, SlidersHorizontal, Sprout, ChevronRight, LoaderCircle, CheckCircle2 } from 'lucide-react';
import { BROKER, TOPIC, WOKWI, Measurement, isFresh, makeCommand, mergeReadings, normalizeTimestamp, type Reading, type LogEvent } from '../lib/protocol';

const date=(t:number)=>new Date(t).toLocaleString('es-CO',{timeZone:'America/Bogota',day:'2-digit',month:'short',hour:'2-digit',minute:'2-digit',second:'2-digit'});
const hour=(t:number)=>new Date(t).toLocaleTimeString('es-CO',{timeZone:'America/Bogota',hour:'2-digit',minute:'2-digit',second:'2-digit',hour12:false});
const alarmName:Record<string,string>={NORMAL:'Humedad en rango',BAJA:'Humedad baja',ALTA:'Humedad alta',SENSOR:'Sin lectura del sensor'};
const reasons:Record<string,string>={inicio:'Inicio del dispositivo',lectura:'Lectura periódica',conexion:'Conexión recuperada',desconexion:'Conexión perdida · continúa el control local',auto_respaldo:'Regreso automático tras perder conexión',manual_expirado:'Finalizó el control manual remoto',boton:'Cambio desde un botón local',remoto:'Orden remota aplicada',prueba_corte:'Prueba de desconexión iniciada'};

export default function Dashboard(){
 const [connected,setConnected]=useState(false),[lastLive,setLastLive]=useState(0),[now,setNow]=useState(()=>Date.now());
 const [current,setCurrent]=useState<Reading|null>(null),[readings,setReadings]=useState<Reading[]>([]),[events,setEvents]=useState<LogEvent[]>([]);
 const [temperatureAlert,setTemperatureAlert]=useState<TemperatureAlert|null>(null);
 const [humidityAlert,setHumidityAlert]=useState<HumidityAlert|null>(null);
 const [hours,setHours]=useState(1),[total,setTotal]=useState(0),[stored,setStored]=useState(false),[storageError,setStorageError]=useState('');
 const [notice,setNotice]=useState('Conectando con el invernadero…'),[pending,setPending]=useState<string|null>(null),[queueSize,setQueueSize]=useState(0),[recovered,setRecovered]=useState(0);
 const client=useRef<MqttClient|null>(null),currentRef=useRef<Reading|null>(null),lastLiveRef=useRef(0),pendingRef=useRef<{id:string,op:string,at:number}|null>(null);
 const sampleQueue=useRef<Reading[]>([]),eventQueue=useRef<LogEvent[]>([]),saving=useRef(false),active=useRef(true),syncedBoot=useRef('');
 const received=new Set<string>();
 const [guideOpen,setGuideOpen]=useState(false),[eventFilter,setEventFilter]=useState('Todo');
 const guideRef=useRef<HTMLDialogElement>(null);
 useEffect(()=>{if(guideOpen)guideRef.current?.showModal();else guideRef.current?.close();},[guideOpen]);
 const fresh=isFresh(connected,lastLive,now);
 const liveTemperatureAlert=fresh&&temperatureAlert&&isRecentTemperatureReading(temperatureAlert.reading,Date.now())?temperatureAlert:null;
 const liveHumidityAlert=fresh&&humidityAlert&&isRecentHumidityReading(humidityAlert.reading,Date.now())?humidityAlert:null;
 const visible=useMemo(()=>readings.filter(r=>r.ts>=now-hours*3600000),[readings,hours,now]);
 const log=(kind:string,detail:string,level:LogEvent['level']='info',id?:string,at?:number)=>{
   const e={id:id??crypto.randomUUID(),at:at??Date.now(),kind,detail,level};
   eventQueue.current.push(e);setEvents(old=>[e,...old.filter(x=>x.id!==e.id)].sort((a,b)=>b.at-a.at).slice(0,80));
 };
 async function loadHistory(h:number){
  try{const data=await readRecords(h);
   if(!active.current)return;setReadings(old=>mergeReadings(old,data.readings));setEvents(old=>{const all=new Map([...data.events,...old].map(e=>[e.id,e]));return [...all.values()].sort((a,b)=>b.at-a.at).slice(0,80)});setTotal(data.total);setStored(true);
  }catch{if(active.current)setStorageError('Historial no disponible. Se reintentará al guardar.');}
 }
 async function flush(){
  if(saving.current||!active.current||(!sampleQueue.current.length&&!eventQueue.current.length))return;
  saving.current=true;const batch=sampleQueue.current.slice(0,50),logs=eventQueue.current.slice(0,20);
  try{await saveRecords(batch,logs);sampleQueue.current.splice(0,batch.length);eventQueue.current.splice(0,logs.length);setStorageError('');setStored(true);
  }catch{setStorageError('Guardado pendiente. Conserva abierto el panel mientras se restablece la conexión.');}
  finally{saving.current=false;setQueueSize(sampleQueue.current.length);}
 }
 // loadHistory updates state only after its network request settles.
 // eslint-disable-next-line react-hooks/set-state-in-effect
 useEffect(()=>{active.current=true;loadHistory(24);let closed=false;const alarmStates=new Map<string,{seq:number;alarm:string}>();const temperatureMonitor=new TemperatureAlertMonitor();const humidityMonitor=new HumidityAlertMonitor();
  const receive=(raw:unknown,history=false,retained=false)=>{
   const parsed=Measurement.safeParse(raw);if(!parsed.success)return;let r=parsed.data;
   // A delayed/duplicate live packet must not replace the current reading or clear its alerts.
   if(!history&&currentRef.current?.boot===r.boot&&r.seq<=currentRef.current.seq)return;
   // For the initial readings before NTP, identify reception time explicitly.
   r=normalizeTimestamp(r,currentRef.current,Date.now());
   const key=r.boot+':'+r.seq;
   if(!history){setCurrent(r);currentRef.current=r;if(!retained){const t=Date.now();setLastLive(t);lastLiveRef.current=t;}
    if(!retained && syncedBoot.current!==r.boot){syncedBoot.current=r.boot;setNotice('Recibiendo mediciones del ESP32. Controles disponibles.');client.current?.publish(`${TOPIC}/command`,JSON.stringify({op:'SYNC',boot:r.boot}),{qos:0,retain:false});}}
   if(!history&&!retained){
    if(isRecentTemperatureReading(r,Date.now())||r.temperature===null){
    const thermal=temperatureMonitor.observe(r);setTemperatureAlert(thermal.alert);
    if(thermal.changed)log('Alerta',thermal.alert?temperatureAlertMessage(thermal.alert):'Temperatura recuperada dentro de 20–60 °C.',thermal.alert?'warn':'ok',thermal.alert?.id??`${key}:temperature`,r.ts);
    }else setTemperatureAlert(null);
    if(isRecentHumidityReading(r,Date.now())||r.humidity===null){
     const moisture=humidityMonitor.observe(r);setHumidityAlert(moisture.alert);
     if(moisture.changed)log('Alerta',moisture.alert?humidityAlertMessage(moisture.alert):'Humedad recuperada dentro de 50–85 %.',moisture.alert?'warn':'ok',moisture.alert?.id??`${key}:humidity`,r.ts);
    }else setHumidityAlert(null);
   }
   if(received.has(key))return;received.add(key);sampleQueue.current.push(r);setReadings(old=>mergeReadings(old,[r]));setQueueSize(sampleQueue.current.length);
   if(r.reason!=='lectura')log('Dispositivo',reasons[r.reason]??r.reason,r.reason==='desconexion'?'warn':'info',`${key}:event`,r.ts);
   const previous=alarmStates.get(r.boot);if(!previous||r.seq>previous.seq){if((history||retained||r.alarm==='SENSOR'||previous?.alarm==='SENSOR')&&previous?.alarm!==r.alarm&&(previous||r.alarm!=='NORMAL'))log('Alerta',alarmName[r.alarm],r.alarm==='NORMAL'?'ok':'warn',`${key}:alarm`,r.ts);alarmStates.set(r.boot,{seq:r.seq,alarm:r.alarm});}
  };
  import('mqtt').then(module=>{const connect=(module.default??module).connect;
   if(closed)return;const c=connect(BROKER,{clientId:'greenhouse-web-'+crypto.randomUUID().slice(0,12),clean:true,keepalive:15,connectTimeout:12000,reconnectPeriod:3000,queueQoSZero:false,protocolVersion:4});client.current=c;
   c.on('connect',()=>{if(closed)return;setConnected(true);setNotice('Canal conectado. Esperando al ESP32…');syncedBoot.current='';log('Conexión','Dashboard conectado al canal de la simulación.','ok');c.subscribe([`${TOPIC}/telemetry`,`${TOPIC}/history`,`${TOPIC}/ack`,`${TOPIC}/status`],{qos:0});});
   c.on('offline',()=>{if(!closed){setConnected(false);setLastLive(0);lastLiveRef.current=0;syncedBoot.current='';setNotice('Reconectando. El ESP32 conserva su control local.');log('Conexión','Se perdió la conexión del dashboard. Reintento automático.','warn');}});
   c.on('error',()=>{if(!closed)setNotice('El servicio de conexión no responde. Reintentando…');});
   c.on('message',(topic,payload,packet)=>{if(closed||payload.length>15000)return;try{const d=JSON.parse(payload.toString());
    if(topic.endsWith('/telemetry'))receive(d,false,packet.retain);
    else if(topic.endsWith('/history')&&Array.isArray(d)&&d.length<=25){d.forEach((r:unknown)=>receive(r,true));setRecovered(n=>n+d.length);}
    else if(topic.endsWith('/status')&&d.online===false){setLastLive(0);lastLiveRef.current=0;syncedBoot.current='';setNotice('ESP32 desconectado. Esperando su recuperación.');log('Conexión','El dispositivo notificó su desconexión.','warn');}
    else if(topic.endsWith('/ack')&&pendingRef.current?.id===d.id){const p=pendingRef.current!;pendingRef.current=null;setPending(null);const ok=d.ok===true;const msg=ok?`Orden ${p.op==='ON'?'encender':p.op==='OFF'?'apagar':p.op==='AUTO'?'automático':'prueba de desconexión'} confirmada por el ESP32.`:`Orden rechazada: ${String(d.error||'sin detalle').slice(0,100)}`;setNotice(msg);log('Orden',msg,ok?'ok':'warn',d.id);}
   }catch{/* Malformed public messages are ignored. */}});
  }).catch(error=>{console.error('MQTT startup',error);setNotice('No se pudo iniciar el canal. Recarga la página.');});
  const tick=setInterval(()=>{setNow(Date.now());const p=pendingRef.current;if(p&&Date.now()-p.at>10000){pendingRef.current=null;setPending(null);setNotice('Orden sin confirmación. Revisa el estado antes de repetirla.');log('Orden','La orden no fue confirmada dentro de 10 segundos.','warn',p.id);}},1000);
  const save=setInterval(flush,1500),refresh=setInterval(()=>loadHistory(24),30000);
  return()=>{closed=true;active.current=false;clearInterval(tick);clearInterval(save);clearInterval(refresh);client.current?.end(true);};
 // Connection handlers deliberately use refs to avoid reconnections on renders.
 // eslint-disable-next-line react-hooks/exhaustive-deps
 },[]);
 // This synchronizes the selected period with asynchronous persisted records.
 // eslint-disable-next-line react-hooks/set-state-in-effect
 useEffect(()=>{loadHistory(hours)},[hours]);
 function command(op:string){
  const c=client.current,r=currentRef.current;
  if(!c?.connected||!r||!isFresh(true,lastLiveRef.current,Date.now())||pendingRef.current)return false;
  const id=crypto.randomUUID();pendingRef.current={id,op,at:Date.now()};setPending(op);setNotice('Orden enviada. Esperando confirmación del ESP32…');
  c.publish(`${TOPIC}/command`,JSON.stringify(makeCommand(op,r,id)),{qos:0,retain:false},err=>{if(err&&pendingRef.current?.id===id){pendingRef.current=null;setPending(null);setNotice('No se pudo enviar la orden.');}});
  log('Orden enviada',op==='CUT'?'Prueba de pérdida de Wi-Fi durante 20 segundos.':`Solicitud de ${op==='ON'?'encendido':op==='OFF'?'apagado':'modo automático'}.`,'info',`${id}:sent`);
  return true;
 }
 function onVisionPrediction(vision:VisionResult,health:PlantHealth){
  const decision=visionVentilationDecision(vision,currentRef.current,{
   connected:client.current?.connected===true,lastLive:lastLiveRef.current,now:Date.now(),pending:pendingRef.current!==null,
  },health);
  if(decision.action==='none')return decision.message;
  if(decision.action==='blocked'){log('Visión',decision.message,'warn');return decision.message;}
  if(!command('ON')){const message='No se pudo solicitar ventilación por visión: la conexión o la orden pendiente cambió.';log('Visión',message,'warn');return message;}
  log('Visión',`Clase ${vision.predictions[0].label}: solicita ventilación simulada por 3 minutos. No es un diagnóstico.`,'info');
  return decision.message;
 }
 function exportCsv(){
  const lines=['fecha_bogota,fecha_utc,sesion,secuencia,temperatura_c,humedad_pct,modo,ventilacion,alerta,motivo',...visible.map(r=>[JSON.stringify(date(r.ts)),new Date(r.ts).toISOString(),r.boot,r.seq,r.temperature??'',r.humidity??'',r.mode,r.fan?'ON':'OFF',r.alarm,r.reason].join(','))];
  const url=URL.createObjectURL(new Blob(['\uFEFF'+lines.join('\n')],{type:'text/csv;charset=utf-8'}));const a=document.createElement('a');a.href=url;a.download='invernadero-mediciones.csv';a.click();URL.revokeObjectURL(url);
 }
 const alarm=current?.alarm??'NORMAL';
 const eventList=events.filter(e=>eventFilter==='Todo'||(eventFilter==='Alertas'?e.kind==='Alerta':e.kind.startsWith('Orden')));
 const tempHigh=current?.temperature!=null&&current.temperature>30;
 return <div className="site-shell">
  <header className="site-header"><div className="header-inner"><a className="brand" href="#inicio" aria-label="FitoLens, inicio"><span className="brand-mark"><img src="./brand/fitolens-symbol.svg" alt=""/></span><span className="wordmark">FitoLens<span>Visión + IoT</span></span></a><nav aria-label="Navegación principal"><a href="#monitoreo">Mi invernadero</a><a href="#clima">Clima exterior</a><a href="#historial">Historial</a><a href="#eventos">Actividad</a></nav><div className="header-actions"><button className="help-button" aria-label="Cómo funciona" onClick={()=>setGuideOpen(true)}><HelpCircle size={17}/><span>Cómo funciona</span></button><span className="private-badge"><ShieldCheck size={13}/>Demo pública</span></div></div></header>
  <main className="main" id="inicio">
   <section className="hero"><img className="hero-photo" src="./brand/plant-analysis.svg" alt="Ilustración de una planta de Pimientos cuya hoja se está analizando"/><div className="hero-shade"/><div className="hero-content"><div className="hero-kicker"><span/>NATURALEZA + VISIÓN LOCAL</div><h1>Cada hoja.<br/><em>Una mirada más clara.</em></h1><p>Analiza tus capturas, explora qué observa el modelo y consulta el ambiente de tu cultivo.</p><div className="hero-actions"><a href="#camera-title" className="button lime">Analizar una planta <ArrowRight size={17}/></a><a href={WOKWI} target="_blank" rel="noreferrer" className="hero-link">Abrir simulación <ArrowUpRight size={17}/></a></div><div className="hero-bottom"><span>VISIÓN + SENSORES</span><i/>Cultivo de Pimientos</div></div><div className="hero-device"><span className={fresh?'live-dot':'live-dot off'}/><div><strong>{fresh?'Tu invernadero está conectado':'Esperando tu invernadero'}</strong><small>ESP32 + DHT22 · Prototipo simulado</small></div><Wifi size={20}/></div><span className="concept-caption">Ilustración conceptual; no es un resultado del modelo</span></section>
   <section id="monitoreo" className="monitor-section"><div className="section-heading"><div><div className="eyebrow">CADA DATO CUENTA</div><h2>El pulso de tu invernadero<span>.</span></h2><p>Fuente: prototipo simulado en Wokwi · ESP32 + DHT22</p></div><div className={`connection-pill ${fresh?'online':'offline'}`}>{fresh?<span className="live-dot"/>:<WifiOff size={14}/>} {fresh?'En vivo':connected?'Esperando ESP32':'Conectando'}<span className="connection-age">{lastLive?`Hace ${Math.max(0,Math.floor((now-lastLive)/1000))} s`:''}</span></div></div>
   {!fresh&&<div className="banner" role="status"><CircleAlert size={19}/><span>{current?'Mostramos la última lectura conocida. Las alertas en vivo y los controles requieren nuevas lecturas del ESP32.':'Abre Wokwi y pulsa ▶ para conectar tu invernadero. Las lecturas y sus alertas aparecerán aquí.'}</span><a href={WOKWI} target="_blank" rel="noreferrer">Abrir Wokwi <ArrowUpRight size={15}/></a></div>}
   {storageError&&<div className="banner error"><Database size={18}/>{storageError}</div>}
   {liveTemperatureAlert&&<div className="banner error temperature-alert" role="alert"><Thermometer size={19}/><span>{temperatureAlertMessage(liveTemperatureAlert)} Se registra el evento. Solo se captura una foto si se detecta una planta en maceta, con cámara y modo automático activos. Una foto por episodio, respetando el intervalo de 30 s.</span><a href="#camera-title">Revisar cámara <ArrowRight size={15}/></a></div>}
   {liveHumidityAlert&&<div className="banner error humidity-alert" role="alert"><Droplets size={19}/><span>{humidityAlertMessage(liveHumidityAlert)} Se registra el evento. Solo se captura una foto si se detecta una planta en maceta, con cámara y modo automático activos. Una foto por episodio, respetando el intervalo de 30 s.</span><a href="#camera-title">Revisar cámara <ArrowRight size={15}/></a></div>}
   <div className="metrics"><article className="metric temperature"><div className="metric-top"><span className="metric-icon"><Thermometer size={21}/></span><span>Temperatura del aire</span><span className="sensor-tag">°C</span></div><div className="metric-middle"><div className="metric-value">{current?.temperature?.toFixed(1)??'—'}<small>°C</small></div><Sparkline data={readings} field="temperature" color="#bd683d"/></div><div className="metric-bottom"><span className={`reading-badge ${tempHigh?'warm':''}`}>{!current?'Esperando lectura':tempHigh?'Sobre el umbral de encendido':'Lectura ambiental'}</span><span>Ventila &gt;30 °C</span></div></article>
   <article className={`metric humidity ${alarm!=='NORMAL'?'has-alert':''}`}><div className="metric-top"><span className="metric-icon"><Droplets size={21}/></span><span>Humedad relativa</span><span className="sensor-tag">% HR</span></div><div className="metric-middle"><div className="metric-value">{current?.humidity?.toFixed(1)??'—'}<small>%</small></div><Sparkline data={readings} field="humidity" color="#6e8857"/></div><div className="metric-bottom"><span className={`reading-badge ${alarm!=='NORMAL'?'warm':''}`}>{current?alarmName[alarm]:'Esperando lectura'}</span><span>Referencia 50–85 %</span></div></article>
   <article className="metric actuator"><div className="metric-top"><span className="metric-icon"><Fan size={21} className={fresh&&current?.fan?'spinning':''}/></span><span>Ventilación</span><span className="sensor-tag">ACTUADOR</span></div><div className="metric-middle"><div className="metric-word">{current?(current.fan?'Encendida':'Apagada'):'Sin datos'}</div><span className={`fan-orbit ${fresh&&current?.fan?'running':''}`}><Fan size={30} className={fresh&&current?.fan?'spinning':''}/></span></div><div className="metric-bottom"><span className="reading-badge">{current?.mode==='MANUAL'?'Modo manual':'Modo automático'}</span><span>LED de demostración</span></div></article></div>
   <div className="control-card" id="control"><div className="control-heading"><div className="control-title"><SlidersHorizontal size={20}/><div><h3>Tú decides cómo cuidar.</h3><p>Elige automático o toma el control durante 3 minutos.</p></div></div><span className="control-hint"><ShieldCheck size={14}/>Confirmación del dispositivo</span></div><div className="control-options"><button aria-label="Automático" aria-pressed={current?.mode==='AUTO'} className={`control-option ${current?.mode==='AUTO'?'selected':''}`} onClick={()=>command('AUTO')} disabled={!fresh||!!pending}><span className="control-symbol"><RotateCcw size={22}/></span><span><strong>Automático</strong><small>Se ajusta a la temperatura</small></span><span className="option-check">{current?.mode==='AUTO'?<Check size={13}/>:null}</span></button><button aria-label="Encender" aria-pressed={current?.mode==='MANUAL'&&current.fan} className={`control-option ${current?.mode==='MANUAL'&&current.fan?'selected':''}`} onClick={()=>command('ON')} disabled={!fresh||!!pending}><span className="control-symbol"><Power size={22}/></span><span><strong>Encender</strong><small>Ventilación manual · 3 min</small></span><span className="option-check">{current?.mode==='MANUAL'&&current.fan?<Check size={13}/>:null}</span></button><button aria-label="Apagar" aria-pressed={current?.mode==='MANUAL'&&!current.fan} className={`control-option ${current?.mode==='MANUAL'&&!current.fan?'selected':''}`} onClick={()=>command('OFF')} disabled={!fresh||!!pending}><span className="control-symbol"><Power size={22}/></span><span><strong>Apagar</strong><small>Pausa manual · 3 min</small></span><span className="option-check">{current?.mode==='MANUAL'&&!current.fan?<Check size={13}/>:null}</span></button></div><div className="command-notice" role="status">{pending?<LoaderCircle size={15} className="spinning"/>:fresh?<CheckCircle2 size={15}/>:<WifiOff size={15}/>}<span>{notice}</span><small>Al perder conexión, el ESP32 vuelve a automático.</small></div></div></section>
   <CameraSection reading={current} onPrediction={onVisionPrediction} temperatureAlert={liveTemperatureAlert} humidityAlert={liveHumidityAlert}/>
   <MotionTelemetry reading={current}/>
   <EnvironmentInference reading={current} readings={readings} fresh={fresh}/>
   <CloudTelemetry/>
   <WeatherSection reading={current} live={fresh} now={now}/>
   <aside className="storage-boundary" role="note"><strong>Historial de este navegador</strong><p>Esta demo guarda las lecturas en este dispositivo mientras la página está abierta. No sincroniza el historial entre compañeros. Exporta el CSV para compartirlo; al borrar los datos del navegador se elimina esta copia. Todos controlan el mismo prototipo simulado.</p></aside><section id="historial" className="history-section"><div className="section-heading"><div><div className="eyebrow">OBSERVA LA EVOLUCIÓN</div><h2>Pequeños cambios. Grandes pistas<span>.</span></h2><p>{visible.length.toLocaleString('es-CO')} lecturas en esta vista · Hora de Colombia</p></div><div className="history-actions"><select aria-label="Período del historial" value={hours} onChange={e=>setHours(Number(e.target.value))}><option value="1">Última hora</option><option value="6">Últimas 6 horas</option><option value="24">Últimas 24 horas</option><option value="168">Últimos 7 días</option></select><button className="button secondary" onClick={exportCsv} disabled={!visible.length} aria-label="Descargar mediciones CSV"><Download size={16}/><span>Exportar CSV</span></button></div></div><div className="charts"><Chart data={visible} field="temperature" title="Temperatura" color="#be713f" unit="°C" thresholds={[27,30]}/><Chart data={visible} field="humidity" title="Humedad relativa" color="#62794e" unit="%" thresholds={[50,85]}/></div><div className="history-meta"><span><Database size={13}/>{storageError?'Guardado pendiente':queueSize?`${queueSize} lecturas por guardar`:stored?'Historial guardado':'Consultando historial'}</span><span>El historial continúa disponible al volver.</span></div></section>
   <section className="lower-grid"><article className="events-card" id="eventos"><div className="card-heading"><div><div className="eyebrow">LO QUE ESTÁ PASANDO</div><h3>Actividad del sistema</h3></div><span className="event-count">{events.length}</span></div><div className="event-filters" aria-label="Filtrar actividad">{['Todo','Alertas','Órdenes'].map(f=><button key={f} aria-pressed={eventFilter===f} className={eventFilter===f?'active':''} onClick={()=>setEventFilter(f)}>{f}</button>)}</div><div className="event-list">{eventList.length?eventList.slice(0,18).map(e=><div className="event" key={e.id}><span className={`event-icon ${e.level}`}>{e.kind==='Alerta'?<CircleAlert size={15}/>:e.kind.startsWith('Orden')?<SlidersHorizontal size={15}/>:<Radio size={15}/>}</span><div><strong>{e.kind}</strong><p>{e.detail}</p></div><time>{hour(e.at)}</time></div>):<div className="empty-events"><Activity size={23}/><p>{eventFilter==='Todo'?'Los eventos aparecerán al conectar tu invernadero.':'No hay eventos de este tipo en la lista reciente.'}</p></div>}</div></article>
   <article className="demo-card"><div className="demo-top"><span className="lab-icon"><FlaskConical size={24}/></span><span>PRUEBA EL PROTOTIPO</span></div><h3>Conexión fuera.<br/>Cuidado dentro.</h3><p>Prueba qué ocurre cuando el invernadero pierde Internet: el control local sigue trabajando.</p><div className="demo-flow"><span><WifiOff size={16}/>Desconecta</span><ChevronRight size={14}/><span><RotateCcw size={16}/>Recupera</span></div><button className="button lime" disabled={!fresh||!!pending} onClick={()=>command('CUT')} aria-label="Probar desconexión (20 s)">Probar desconexión <span>20 s</span><ArrowUpRight size={17}/></button><small>Solo afecta al Wi-Fi de la simulación. Los controles se bloquean hasta recibir datos nuevos.</small><button className="text-button" onClick={()=>setGuideOpen(true)}>Ver guía de demostración <ArrowRight size={15}/></button></article></section>
   <section className="project-note"><Sprout size={23}/><div><strong>Tecnología que empieza por entender la naturaleza.</strong><p>Prototipo académico de monitoreo y ventilación. Los rangos son educativos y deben ajustarse a cada cultivo.</p></div><a href={WOKWI} target="_blank" rel="noreferrer">Explorar circuito <ArrowUpRight size={16}/></a></section>
   <footer><div className="footer-top"><a className="brand" href="#inicio"><span className="brand-mark"><img src="./brand/fitolens-symbol.svg" alt=""/></span><span className="wordmark">FitoLens<span>Visión + IoT</span></span></a><span>Cultivar mejor empieza por conocer.</span><a href="./brand/fitolens-symbol.svg" download="FitoLens_Logo.svg">Descargar logo <Download size={14}/></a></div><details><summary>Acerca de los datos, la conexión y el alcance</summary><p>Las lecturas vienen del ESP32 simulado. Se guardan en el navegador de este dispositivo mientras el panel está abierto. No hay una base central compartida en esta versión. El dispositivo conserva hasta 720 lecturas recientes en memoria (aproximadamente una hora a 5 segundos por lectura) y las reenvía al reconectar. Detener o reiniciar Wokwi borra ese búfer; el historial guardado permanece. Los huecos en las gráficas indican períodos sin registros.</p><p>El canal MQTT de Mosquitto es público y de pruebas. Cualquier persona que conozca el canal puede interactuar con la simulación: esta configuración no debe controlar equipos físicos. Ejecuta una sola copia del circuito a la vez. El panel es una demo pública; el historial de cada navegador es independiente. Borrar los datos del navegador elimina ese historial. Registros guardados: {total}. Lecturas recibidas como recuperación en esta sesión: {recovered}. La planta del encabezado es una ilustración original de análisis, no una captura ni un mapa real del modelo. La ventilación por visión es una regla experimental, no un tratamiento agrícola.</p></details><div className="footer-bottom"><span>FitoLens · Visión de plantas y ambiente</span><span>ESP32 / DHT22 / Wokwi</span></div></footer>
  </main>
  <dialog ref={guideRef} className="guide-dialog" onCancel={()=>setGuideOpen(false)}><button className="dialog-close" aria-label="Cerrar guía" onClick={()=>setGuideOpen(false)} autoFocus><X size={20}/></button><span className="guide-icon"><Sprout size={27}/></span><div className="eyebrow">BIENVENIDO A FITOLENS</div><h2>Tu primera demostración,<br/>paso a paso.</h2><p className="guide-intro">Abre el circuito y este panel en dos pestañas. Mantén una sola simulación ejecutándose.</p><ol className="guide-steps"><li><span>01</span><div><strong>Conecta el invernadero</strong><p>En Wokwi, pulsa ▶. Espera a que este panel muestre “En vivo”.</p></div></li><li><span>02</span><div><strong>Cambia el ambiente</strong><p>Haz clic en el DHT22. Lleva la temperatura a 31 °C para encender la ventilación; baja a 26 °C para apagarla. Entre 27 y 30 °C conserva el estado.</p></div></li><li><span>03</span><div><strong>Toma el control</strong><p>Prueba Encender, Apagar y Automático. Comprueba la confirmación y el LED verde del circuito. El modo manual remoto dura 3 minutos.</p></div></li><li><span>04</span><div><strong>Analiza y comparte la evidencia</strong><p>Captura una hoja y pulsa Analizar hoja para ver Grad-CAM. Con v4-sensors, una clase de Pimientos no saludable ≥70 % solicita ventilación por 3 minutos; una clase saludable no cambia el estado. Verifica la confirmación, no solo la predicción. Exporta fotos, sensores y mapas en ZIP/CSV.</p></div></li></ol><a className="button lime" href={WOKWI} target="_blank" rel="noreferrer">Abrir mi simulación <ArrowUpRight size={17}/></a><p className="guide-foot">Datos del prototipo. No representa una instalación agrícola real.</p></dialog>
 </div>
}
