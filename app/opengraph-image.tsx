import BrandLogo from '@/components/BrandLogo';
import { renderSafeOgImage } from '@/lib/ogImageResponse';

export const runtime = 'nodejs';
export const alt = 'Scrolly — Reels Tarzı İki Dilli Mikro Keşif Platformu';
export const size = { width: 1200, height: 630 };
export const contentType = 'image/png';

export default async function OpenGraphImage() {
  return renderSafeOgImage(
    (
      <div
        style={{
          width: '100%',
          height: '100%',
          display: 'flex',
          background: 'linear-gradient(165deg, #F8FAFC 0%, #F1F5F9 55%, #EEF2FF 100%)',
          padding: '36px',
          fontFamily: 'sans-serif',
        }}
      >
        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            justifyContent: 'space-between',
            width: '100%',
            height: '100%',
            background: '#FFFFFF',
            borderRadius: '28px',
            border: '2px solid #E2E8F0',
            borderTop: '8px solid #4F46E5',
            padding: '44px 52px 36px',
          }}
        >
          <div style={{ display: 'flex', flexDirection: 'column', gap: '18px' }}>
            <div
              style={{
                display: 'flex',
                fontSize: '56px',
                fontWeight: 800,
                lineHeight: 1.12,
                color: '#0F172A',
              }}
            >
              Tek Saniyede Bilimsel Mikro Keşifler
            </div>
            <div
              style={{
                display: 'flex',
                fontSize: '26px',
                fontWeight: 600,
                lineHeight: 1.38,
                color: '#475569',
              }}
            >
              Uzay, Doğa, Bilim, Tarih, İnsan Vücudu ve TR/EN Dil Öğrenme · Doğrulanmış kaynaklarla Reels deneyimi.
            </div>
          </div>

          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              width: '100%',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '16px' }}>
              <BrandLogo size={72} id="og-brand" title="Scrolly" />
              <div style={{ display: 'flex', flexDirection: 'column' }}>
                <span style={{ fontSize: '28px', fontWeight: 800, color: '#0F172A' }}>Scrolly</span>
                <span style={{ fontSize: '22px', fontWeight: 700, color: '#64748B' }}>scrolly.live</span>
              </div>
            </div>
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                padding: '12px 22px',
                borderRadius: '999px',
                background: '#EEF2FF',
                border: '2px solid #C7D2FE',
                color: '#4338CA',
                fontSize: '20px',
                fontWeight: 800,
              }}
            >
              TR / EN
            </div>
          </div>
        </div>
      </div>
    ),
    {
      ...size,
      fallbackKicker: 'SCROLLY · TR / EN',
      fallbackTitle: 'Tek Saniyede Bilimsel Mikro Keşifler',
      fallbackSubtitle: 'Uzay, Doğa, Bilim, Tarih, İnsan Vücudu ve TR/EN Dil Öğrenme · scrolly.live',
    }
  );
}
