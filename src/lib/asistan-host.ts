export const assistantHost='asistan.markamotoru.com';
export function isAssistant(host:string|null){
 const value=host?.toLowerCase().split(':')[0];
 return value===assistantHost || (process.env.NODE_ENV==='development' && value==='asistan.localhost');
}
export function sameOrigin(headers:Headers){
 const host=headers.get('host');
 return !!host && headers.get('origin')===`${process.env.NODE_ENV==='development'?'http':'https'}://${host}`;
}
