import React from 'react';
import { MessageCircle } from 'lucide-react';

export function WixOrderWhatsAppLink({number,missing}:{number?:string;missing?:string}) {
 if(typeof number!=='string'||!/^[1-9]\d{7,14}$/.test(number)){
  return missing?<p className="mt-2 text-xs text-stone-600">{missing}</p>:null;
 }
 // Deliberately no text parameter: this opens the conversation, never an order notice.
 return <a href={`https://wa.me/${number}`} target="_blank" rel="noopener noreferrer"
  className="my-1 inline-flex min-h-10 items-center gap-1.5 rounded-lg px-2 text-sm font-semibold text-emerald-800 underline underline-offset-2">
  <MessageCircle aria-hidden="true" className="h-4 w-4 shrink-0" />Abrir conversa no WhatsApp
 </a>;
}
