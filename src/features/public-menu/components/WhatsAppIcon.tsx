export function WhatsAppIcon({ size = 18 }: { size?: number }) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      <path d="M21 11.5a9 9 0 0 1-13.1 8L3 21l1.5-4.9A9 9 0 1 1 21 11.5Z" />
      <path d="m8.1 7.2 1.5-.2 1.1 2.6-1.1 1.1a8.1 8.1 0 0 0 3.6 3.6l1.1-1.1 2.6 1.1-.2 1.5c-.1.9-1 1.5-1.9 1.3-4.2-.8-7.5-4.1-8.3-8.3-.2-.9.4-1.8 1.3-1.9Z" />
    </svg>
  );
}
