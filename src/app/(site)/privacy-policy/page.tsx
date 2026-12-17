import type { Metadata } from "next";
import Header from "../../../components/sites/mkt88/app/Header";
import RegionButtons from "../../../components/sites/mkt88/app/RegionButtons";
import Footer from "../../../components/sites/mkt88/app/Footer";

export const metadata: Metadata = {
  title: "Privacy Policy | MKT88 4D",
  description: "How MKT88 4D handles website, app and advertising data, including Google AdMob and Google AdSense.",
  alternates: { canonical: "/privacy-policy" },
};

export default function Page() {
  return (
    <>
      <Header />
      <RegionButtons />
      <main className="container flex-shrink-0" style={{ minHeight: "60vh" }}>
        <div className="row">
          <div className="col-sm-12 mt-3 mb-4">
            <h1 className="h4 mb-3">Privacy Policy</h1>
            <p>This Privacy Policy explains how MKT88 4D (mkt88.my and the MKT88 4D Android app) handles information. The website and app display 4D lottery draw results for information purposes only. We do not operate, sell, or endorse any lottery or betting product.</p>

            <h2 className="h6 mt-4">Information we handle</h2>
            <p>We do not ask for an account, name, email address, phone number or payment details. The website only loads publicly available draw results. If you allow result alerts in the Android app, Google Firebase Cloud Messaging provides a device registration token. The app sends that token and your selected language to our server so it can deliver the alerts you requested. You can stop alerts in the app or by disabling notifications in Android settings.</p>

            <h2 className="h6 mt-4">Advertising and AdMob</h2>
            <p>The Android app uses Google AdMob to display advertisements. AdMob may collect and process an advertising identifier, device information, approximate location and interactions with ads. You can limit ad personalisation or reset your advertising ID in your Android device settings.</p>
            <p>The website may use Google AdSense for web advertising. Advertising partners may use cookies to serve and measure ads. You can opt out of personalised advertising through Google&rsquo;s Ads Settings.</p>

            <h2 className="h6 mt-4">Cookies</h2>
            <p>We use no cookies of our own. Third-party advertising providers may set cookies to measure ad performance.</p>

            <h2 className="h6 mt-4">Contact</h2>
            <p>If you have questions about this policy, please contact the site operator at <a href="mailto:9666ninesixsixsix@gmail.com">9666ninesixsixsix@gmail.com</a>.</p>
          </div>
        </div>
      </main>
      <Footer />
    </>
  );
}
