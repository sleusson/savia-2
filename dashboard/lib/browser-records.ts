import { Measurement, EventSchema, type Reading, type LogEvent } from './protocol';
import { PHOTO_LABELS, type PhotoLabel, type PhotoRecord } from './photo-dataset';
import { VisionResultSchema, type VisionResult } from './vision-result';
import { PlantDetectionSchema } from './plant-detection';
import { CAPTURE_TRIGGERS } from './automatic-capture';
import { temperatureBand, humidityBand } from './temperature-alert';
import { PlantHealthSchema, type PlantHealth } from './plant-health';
import { HealthReferenceSchema, type HealthReference } from './plant-health-evaluation';
import { loadPhotoImage } from './photo-image';
let connection:Promise<IDBDatabase>|undefined;
function db(){
 if(!connection)connection=new Promise<IDBDatabase>((resolve,reject)=>{
  const req=indexedDB.open('savia-iot-history-v1',2);
  req.onupgradeneeded=()=>{const d=req.result;if(!d.objectStoreNames.contains('readings')){const r=d.createObjectStore('readings',{keyPath:['boot','seq']});r.createIndex('ts','ts');}if(!d.objectStoreNames.contains('events')){const e=d.createObjectStore('events',{keyPath:'id'});e.createIndex('at','at');}if(!d.objectStoreNames.contains('photos')){const p=d.createObjectStore('photos',{keyPath:'id'});p.createIndex('capturedAt','capturedAt');}};
  req.onsuccess=()=>{req.result.onversionchange=()=>{req.result.close();connection=undefined;};resolve(req.result);};
  req.onerror=()=>{connection=undefined;reject(req.error);};
  req.onblocked=()=>{connection=undefined;reject(new Error('Cierra otras pestañas de FitoLens para actualizar el historial.'));};
 });
 return connection;
}
function done(tx:IDBTransaction){return new Promise<void>((resolve,reject)=>{tx.oncomplete=()=>resolve();tx.onerror=()=>reject(tx.error);tx.onabort=()=>reject(tx.error??new Error('Guardado interrumpido.'));});}
export async function saveRecords(readings:Reading[],events:LogEvent[]){
 const validReadings=readings.map(r=>Measurement.parse(r));const validEvents=events.map(e=>EventSchema.parse(e));
 const d=await db();const tx=d.transaction(['readings','events'],'readwrite');const finished=done(tx);
 for(const r of validReadings)tx.objectStore('readings').put(r);
 for(const e of validEvents)tx.objectStore('events').put(e);
 await finished;
}
function recent<T>(store:IDBObjectStore,index:string,cutoff:number,limit:number){return new Promise<T[]>((resolve,reject)=>{
 const rows:T[]=[];const req=store.index(index).openCursor(IDBKeyRange.lowerBound(cutoff),'prev');
 req.onsuccess=()=>{const c=req.result;if(!c||rows.length>=limit){resolve(rows);return;}rows.push(c.value as T);c.continue();};req.onerror=()=>reject(req.error);
});}
export async function readRecords(hours:number){
 const d=await db();const tx=d.transaction(['readings','events'],'readonly');const finished=done(tx);
 const rs=tx.objectStore('readings');const es=tx.objectStore('events');
 const count=new Promise<number>((resolve,reject)=>{const r=rs.count();r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});
 const [readings,events,total]=await Promise.all([recent<Reading>(rs,'ts',Date.now()-hours*3600000,6000),recent<LogEvent>(es,'at',0,80),count]);
 await finished;return {readings:readings.reverse(),events,total};
}

const MAX_PHOTOS=100;
const MAX_PHOTO_BYTES=5*1024*1024;
// Persist JPEG bytes rather than browser-managed Blob file references. Legacy Blobs remain readable.
type StoredPhoto=Omit<PhotoRecord,'image'>&{image:Blob|ArrayBuffer};
function photoRecord(photo:StoredPhoto):PhotoRecord{
 return {...photo,image:photo.image instanceof ArrayBuffer?new Blob([photo.image],{type:'image/jpeg'}):photo.image};
}
export async function savePhoto(photo:PhotoRecord){
 if(!photo.id||!Number.isSafeInteger(photo.capturedAt)||!PHOTO_LABELS.includes(photo.label))throw new Error('Los datos de la captura no son válidos.');
 if(!(photo.image instanceof Blob)||photo.image.type!=='image/jpeg'||photo.image.size===0||photo.image.size>MAX_PHOTO_BYTES)throw new Error('La foto debe ser JPEG y pesar menos de 5 MB.');
 if(photo.reading)Measurement.parse(photo.reading);
 if(photo.health)PlantHealthSchema.parse(photo.health);
 if(photo.healthReference)HealthReferenceSchema.parse(photo.healthReference);
 if(photo.plantDetection)PlantDetectionSchema.parse(photo.plantDetection);
 if(photo.capture){
  PlantDetectionSchema.parse(photo.capture.detector);
  if(!CAPTURE_TRIGGERS.includes(photo.capture.trigger)||!Number.isFinite(photo.capture.motionScore)||photo.capture.motionScore<0||photo.capture.motionScore>1)throw new Error('El evento de captura no es válido.');
  if(photo.capture.trigger.startsWith('temperatura-')&&(!photo.capture.temperatureEventId||!photo.reading||`temperatura-${temperatureBand(photo.reading.temperature)}`!==photo.capture.trigger))throw new Error('La captura térmica requiere la lectura extrema y su evento.');
  if(photo.capture.trigger.startsWith('humedad-')&&(!photo.capture.humidityEventId||!photo.reading||`humedad-${humidityBand(photo.reading.humidity)}`!==photo.capture.trigger))throw new Error('La captura por humedad requiere la lectura fuera de rango y su evento.');
 }
 const image=await photo.image.arrayBuffer();
 const d=await db();
 await new Promise<void>((resolve,reject)=>{
  const tx=d.transaction('photos','readwrite');const store=tx.objectStore('photos');let limitExceeded=false;
  const count=store.count();
  count.onsuccess=()=>{if(count.result>=MAX_PHOTOS){limitExceeded=true;tx.abort();return;}store.add({...photo,image});};
  count.onerror=()=>{tx.abort();};
  tx.oncomplete=()=>resolve();
  tx.onabort=()=>reject(limitExceeded?new Error(`Se alcanzó el límite local de ${MAX_PHOTOS} fotos. Exporta y elimina capturas para continuar.`):tx.error??count.error??new Error('No se pudo guardar la foto en este navegador.'));
  tx.onerror=()=>{};
 });
}
export async function readPhotos(){
 const d=await db();const tx=d.transaction('photos','readonly');const finished=done(tx);
 const photos=await recent<StoredPhoto>(tx.objectStore('photos'),'capturedAt',0,MAX_PHOTOS);
 await finished;return photos.map(photoRecord);
}
export async function deletePhoto(id:string){
 const d=await db();const tx=d.transaction('photos','readwrite');const finished=done(tx);
 tx.objectStore('photos').delete(id);await finished;
}
export async function savePhotoPrediction(id:string,result:VisionResult){
 const vision=VisionResultSchema.parse(result);
 await updatePhoto(id,photo=>({...photo,vision}),'No se pudo guardar el resultado del modelo.');
}
export async function savePhotoHealth(id:string,result:PlantHealth){
 const health=PlantHealthSchema.parse(result);
 await updatePhoto(id,photo=>({...photo,health}),'No se pudo guardar la evaluación visual general.');
}
export async function savePhotoHealthReference(id:string,result:HealthReference|undefined){
 const healthReference=result===undefined?undefined:HealthReferenceSchema.parse(result);
 await updatePhoto(id,photo=>({...photo,healthReference}),'No se pudo guardar la referencia visual.');
}
export async function restorePhotoImage(id:string,file:Blob):Promise<Blob>{
 if(file.size===0||file.size>MAX_PHOTO_BYTES)throw new Error('La copia debe ser un JPEG de hasta 5 MB.');
 const bytes=await file.arrayBuffer();const header=new Uint8Array(bytes,0,Math.min(3,bytes.byteLength));
 if(header.length<3||header[0]!==0xff||header[1]!==0xd8||header[2]!==0xff)throw new Error('La copia seleccionada no es un JPEG válido.');
 const image=new Blob([bytes],{type:'image/jpeg'});
 const decoded=await loadPhotoImage(image);
 const width=decoded.width,height=decoded.height;decoded.close();
 const d=await db();
 await new Promise<void>((resolve,reject)=>{
  const tx=d.transaction('photos','readwrite');const store=tx.objectStore('photos');let error:Error|undefined;
  const request=store.get(id);
  request.onsuccess=()=>{
   const photo:StoredPhoto|undefined=request.result;
   if(!photo)error=new Error('La foto ya no está guardada.');
   else if(photo.vision?.crop&&(photo.vision.crop.sourceWidth!==width||photo.vision.crop.sourceHeight!==height))
    error=new Error('Las dimensiones no coinciden con la foto analizada. Selecciona la copia original correcta.');
   if(error){tx.abort();return;}
   try{store.put({...photo,image:bytes});}
   catch(reason){error=reason instanceof Error?reason:new Error('No se pudo restaurar la foto.');tx.abort();}
  };
  tx.oncomplete=()=>resolve();
  tx.onabort=()=>reject(error??tx.error??new Error('No se pudo restaurar la foto.'));
 });
 return image;
}
async function updatePhoto(id:string,update:(photo:StoredPhoto)=>StoredPhoto,failure:string){
 const d=await db();
 const image=await new Promise<Blob|ArrayBuffer>((resolve,reject)=>{
  const tx=d.transaction('photos','readonly');const request=tx.objectStore('photos').get(id);let photo:StoredPhoto|undefined;
  request.onsuccess=()=>{photo=request.result;};
  tx.oncomplete=()=>{
   if(!photo){reject(new Error('La foto ya no está guardada.'));return;}
   if(!(photo.image instanceof Blob)&&!(photo.image instanceof ArrayBuffer)){reject(new Error('La foto original guardada no es válida.'));return;}
   resolve(photo.image);
  };
  tx.onabort=()=>reject(tx.error??new Error('No se pudo leer la foto original.'));
 });
 // Migrate a readable legacy Blob outside the write transaction; no image decoding or re-encoding.
 const storedImage=image instanceof Blob?await image.arrayBuffer():image;
 await new Promise<void>((resolve,reject)=>{
  const tx=d.transaction('photos','readwrite');const store=tx.objectStore('photos');let missing=false;let writeError:unknown;
  const request=store.get(id);
  request.onsuccess=()=>{
   const photo:StoredPhoto|undefined=request.result;if(!photo){missing=true;tx.abort();return;}
   // A restore in another tab may have replaced the image while legacy bytes were being read.
   try{store.put({...update(photo),image:photo.image instanceof ArrayBuffer?photo.image:storedImage});}
   catch(error){writeError=error;tx.abort();}
  };
  tx.oncomplete=()=>resolve();
  tx.onabort=()=>reject(missing?new Error('La foto ya no está guardada.'):writeError??tx.error??new Error(failure));
 });
}
export async function savePhotoLabel(id:string,label:PhotoLabel){
 if(!PHOTO_LABELS.includes(label))throw new Error('La etiqueta de la foto no es válida.');
 await updatePhoto(id,photo=>({...photo,label}),'No se pudo guardar la etiqueta.');
}
