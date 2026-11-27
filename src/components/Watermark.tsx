export default function Watermark({ printOnly = false }: { printOnly?: boolean }) {
  return (
    <small className={`creator-watermark${printOnly ? ' print-watermark' : ''}`}>
      Developed by Elijah Ortega
    </small>
  );
}
