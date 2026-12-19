import type { Metadata } from "next";
import { LegalPage, LEGAL_CONTACT_EMAIL } from "@/features/legal/legal-page";

export const metadata: Metadata = {
  title: "Veri Silme / Data Deletion · Marka Motoru",
  description: "Marka Motoru'ndaki verilerinizi silme talimatları.",
  robots: { index: true, follow: true },
};

export default function DataDeletionPage() {
  const mail = <a href={`mailto:${LEGAL_CONTACT_EMAIL}`}>{LEGAL_CONTACT_EMAIL}</a>;
  return (
    <LegalPage title="Veri Silme Talimatları / Data Deletion Instructions">
      <h2>Türkçe</h2>
      <p>Marka Motoru&apos;nda saklanan verilerinizi aşağıdaki yollardan biriyle sildirebilirsiniz.</p>
      <h3>1. Facebook üzerinden erişimi kaldırın</h3>
      <ol>
        <li>Facebook&apos;ta <strong>Ayarlar ve Gizlilik → Ayarlar → Uygulamalar ve İnternet Siteleri</strong> bölümünü açın.</li>
        <li>Listede uygulamamızı bulun ve <strong>Kaldır</strong>&apos;a tıklayın.</li>
      </ol>
      <p>Erişim kaldırıldığında uygulama artık sayfanıza erişemez ve paylaşım yapamaz.</p>
      <h3>2. Verilerinizin silinmesini isteyin</h3>
      <p>
        {mail} adresine <strong>&quot;Veri silme talebi&quot;</strong> konulu bir e-posta gönderin ve Facebook sayfanızın
        adını veya bağlantısını yazın. Bağlı hesap bilgileriniz, erişim anahtarlarınız ve bizim oluşturduğumuz gönderi
        kayıtları en geç 30 gün içinde silinir ve size e-postayla onay verilir.
      </p>
      <p>Facebook&apos;ta yayınlanmış gönderiler sayfanıza aittir; onları Facebook üzerinden siz silebilirsiniz.</p>

      <h2 style={{ marginTop: 40 }}>English</h2>
      <p>You can have your data stored in Marka Motoru deleted in either of the following ways.</p>
      <h3>1. Remove access on Facebook</h3>
      <ol>
        <li>On Facebook, open <strong>Settings &amp; Privacy → Settings → Apps and Websites</strong>.</li>
        <li>Find our app and click <strong>Remove</strong>.</li>
      </ol>
      <p>Once removed, the app can no longer access or publish to your Page.</p>
      <h3>2. Request deletion of your data</h3>
      <p>
        Email {mail} with the subject <strong>&quot;Data deletion request&quot;</strong> and include your Facebook Page name or
        link. Your connected account details, access tokens and the post records we created will be deleted within 30 days,
        and you will receive a confirmation by email.
      </p>
      <p>Posts already published on Facebook belong to your Page; you can delete them on Facebook.</p>
    </LegalPage>
  );
}
