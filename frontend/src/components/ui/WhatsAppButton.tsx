import { Icon } from './Icons';

interface WhatsAppButtonProps {
  phoneNumber: string;
  label?: string;
}

function toWhatsAppPhone(phoneNumber: string): string {
  const digits = phoneNumber.replace(/\D/g, '');
  const withoutInternationalPrefix = digits.startsWith('00') ? digits.slice(2) : digits;

  // Phone numbers entered by this app use Egypt's local 0-prefixed format.
  if (withoutInternationalPrefix.startsWith('0')) {
    return `20${withoutInternationalPrefix.slice(1)}`;
  }

  return withoutInternationalPrefix;
}

/**
 * Opens a WhatsApp conversation for the given phone number.
 */
export default function WhatsAppButton({ phoneNumber, label }: WhatsAppButtonProps) {
  const whatsappPhone = toWhatsAppPhone(phoneNumber);

  return (
    <a
      href={`https://wa.me/${whatsappPhone}`}
      target="_blank"
      rel="noopener noreferrer"
      className="whatsapp-button"
      title={`تواصل عبر واتساب (${phoneNumber})`}
    >
      <Icon name="whatsapp" />
      <span>{label || 'واتساب'}</span>
    </a>
  );
}
