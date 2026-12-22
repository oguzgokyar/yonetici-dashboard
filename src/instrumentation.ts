export async function register(){
 if(process.env.NEXT_RUNTIME!=="nodejs"||process.env.NEXT_PHASE==="phase-production-build")return;
 const global=globalThis as typeof globalThis & {assistantWorker?:NodeJS.Timeout};
 if(global.assistantWorker)return;
 const run=async()=>{try{const {syncEnabled}=await import("./lib/server/asistan-data");await syncEnabled()}catch{console.error("[Asistan] Veri güncellemesi tamamlanamadı.")}finally{global.assistantWorker=setTimeout(run,15*60*1000);global.assistantWorker.unref()}};
 global.assistantWorker=setTimeout(run,60000);global.assistantWorker.unref();
}
