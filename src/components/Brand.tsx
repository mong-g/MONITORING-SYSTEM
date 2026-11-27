import Image from 'next/image';

export default function Brand() {
  return (
    <>
      <Image
        className="brand-logo"
        src="/branding/onyx-logo.png"
        alt="ONYX Casino logo"
        width={800}
        height={800}
        unoptimized
      />
      <div>
        <strong>
          ONYX<span>STAFFCONNECT</span>
        </strong>
        <small>PEOPLE. OPERATIONS. CONNECTED.</small>
      </div>
    </>
  );
}
