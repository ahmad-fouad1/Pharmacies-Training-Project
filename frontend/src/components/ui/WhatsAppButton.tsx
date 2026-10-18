import { Icon } from './Icons';

interface WhatsAppButtonProps {
  phoneNumber: string;
  label?: string;
}

/**
 * Opens WhatsApp with a pre-filled message for the given phone number.
 * Phone should be in international format without + or spaces (e.g., "201555582452").
 */
export default function WhatsAppButton({ phoneNumber, label }: WhatsAppButtonProps) {
  const handleClick = () => {
    // Clean the phone number - remove spaces, dashes, plus signs
    const cleanPhone = phoneNumber.replace(/[\s\-+]/g, '');
    const url = `https://api.whatsapp.com/send/?phone=${cleanPhone}&text&type=phone_number&app_absent=0`;
    window.open(url, '_blank', 'noopener,noreferrer');
  };

  return (
    <button
      type="button"
      className="whatsapp-button"
      onClick={handleClick}
      title={`Contact via WhatsApp (${phoneNumber})`}
    >
      <Icon name="whatsapp" />
      <span>{label || 'WhatsApp'}</span>
    </button>
  );
}
