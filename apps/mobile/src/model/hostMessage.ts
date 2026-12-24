/**
 * The host's link with the person's first message filled in. Only a chat with a WhatsApp number takes one
 * (https://faq.whatsapp.com/5913398998672934); a group invite and an Instagram page open as they are.
 */
export function withFirstMessage(link: string, message: string): string {
  return /^https?:\/\/wa\.me\/\d+$/i.test(link) ? `${link}?text=${encodeURIComponent(message)}` : link;
}
