import type { Metadata } from "next";
import { LegalPage, LEGAL_CONTACT_EMAIL, LEGAL_OPERATOR } from "@/features/legal/legal-page";

export const metadata: Metadata = {
  title: "Gizlilik Politikası / Privacy Policy · Marka Motoru",
  description: "Marka Motoru gizlilik politikası ve kişisel verilerin işlenmesi.",
  robots: { index: true, follow: true },
};

export default function PrivacyPage() {
  const mail = <a href={`mailto:${LEGAL_CONTACT_EMAIL}`}>{LEGAL_CONTACT_EMAIL}</a>;
  return (
    <LegalPage title="Gizlilik Politikası / Privacy Policy">
      <h2>Türkçe</h2>
      <p>
        Marka Motoru, {LEGAL_OPERATOR} tarafından işletilen ve yalnızca yetkili ekip üyelerinin kullandığı bir sosyal medya
        içerik planlama ve yayınlama aracıdır. Bu politika, bağlanan Facebook, Instagram ve YouTube hesaplarına ait verilerin
        nasıl işlendiğini açıklar.
      </p>
      <h3>Topladığımız veriler</h3>
      <ul>
        <li>Bağlanan sayfa/hesap kimliği, adı ve profil görseli.</li>
        <li>Platformların yetkilendirme (OAuth) erişim anahtarları; şifreli olarak saklanır.</li>
        <li>Bizim oluşturduğumuz gönderilerin metni, medyası, zamanlaması, yayın durumu ve bağlantısı.</li>
      </ul>
      <p>Takipçilerinize, mesajlarınıza veya üçüncü kişilere ait kişisel verileri toplamayız.</p>
      <h3>Kullanım amacı</h3>
      <p>
        Veriler yalnızca hesap sahibinin talimatıyla gönderi oluşturmak, zamanlamak, yayınlamak ve yayın durumunu göstermek
        için kullanılır. Veriler satılmaz, reklam için kullanılmaz ve üçüncü kişilerle paylaşılmaz. Yayın işlemi, ilgili
        platformun resmî API&apos;si üzerinden yapılır.
      </p>
      <h3>Saklama ve güvenlik</h3>
      <p>
        Veriler kendi sunucularımızda saklanır, erişim anahtarları şifrelenir ve panel parola ile korunur. Hesap bağlantısı
        kaldırıldığında ilgili erişim anahtarları silinir.
      </p>
      <h3>Haklarınız ve veri silme</h3>
      <p>
        Verilerinizin silinmesini veya bir kopyasını istemek için {mail} adresine yazabilirsiniz. Adımlar için{" "}
        <a href="/veri-silme">Veri Silme</a> sayfasına bakın. Talepler en geç 30 gün içinde yanıtlanır.
      </p>
      <h3>İletişim</h3>
      <p>
        {LEGAL_OPERATOR} · {mail}
      </p>

      <h2 style={{ marginTop: 40 }}>English</h2>
      <p>
        Marka Motoru is a social media content planning and publishing tool operated by {LEGAL_OPERATOR} and used only by
        authorized team members. This policy explains how data from connected Facebook, Instagram and YouTube accounts is
        processed.
      </p>
      <h3>Data we collect</h3>
      <ul>
        <li>The connected Page/account ID, name and profile picture.</li>
        <li>Platform authorization (OAuth) access tokens, stored encrypted.</li>
        <li>The text, media, schedule, publishing status and link of posts we create.</li>
      </ul>
      <p>We do not collect personal data of your followers, your messages, or any third parties.</p>
      <h3>How we use data</h3>
      <p>
        Data is used only to create, schedule and publish posts and to show their status, at the account owner&apos;s
        instruction. We do not sell data, use it for advertising, or share it with third parties. Publishing is done through
        each platform&apos;s official API.
      </p>
      <h3>Retention and security</h3>
      <p>
        Data is stored on our own servers, access tokens are encrypted and the dashboard is password protected. When an
        account is disconnected, its access tokens are deleted.
      </p>
      <h3>Your rights and data deletion</h3>
      <p>
        To request deletion or a copy of your data, email {mail}. See the <a href="/veri-silme">Data Deletion</a> page for
        instructions. Requests are answered within 30 days.
      </p>
      <h3>Contact</h3>
      <p>
        {LEGAL_OPERATOR} · {mail}
      </p>
    </LegalPage>
  );
}
