package com.mkt88.app;

import android.graphics.Color;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.util.Log;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowManager;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebResourceRequest;
import android.webkit.RenderProcessGoneDetail;
import android.widget.FrameLayout;
import android.widget.ImageView;

import androidx.core.splashscreen.SplashScreen;

import com.getcapacitor.BridgeActivity;
import com.getcapacitor.Bridge;
import com.getcapacitor.BridgeWebViewClient;
import com.google.android.gms.ads.AdListener;
import com.google.android.gms.ads.AdRequest;
import com.google.android.gms.ads.AdSize;
import com.google.android.gms.ads.AdView;
import com.google.android.gms.ads.LoadAdError;
import com.google.android.gms.ads.MobileAds;
import com.google.android.gms.ads.initialization.AdapterStatus;
import com.google.android.play.core.appupdate.AppUpdateManager;
import com.google.android.play.core.appupdate.AppUpdateManagerFactory;
import com.google.android.play.core.appupdate.AppUpdateOptions;
import com.google.android.play.core.install.model.AppUpdateType;
import com.google.android.play.core.install.model.UpdateAvailability;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.Map;

/**
 * MKT 4D app.
 *
 * The website admin's Bottom banner is preferred for in-app advertising, with
 * AdMob as the fallback. AdSense and the website's side ads are intentionally
 * skipped when the website is opened inside this app.
 */
public class MainActivity extends BridgeActivity {
  private static final int APP_UPDATE_REQUEST = 1001;
  private static final int MAX_RESULT_BYTES = 2 * 1024 * 1024;
  private static final String AD_DIAG_TAG = "MKT88AdsDiag";
  private static final String SITE_CONTENT_URL = "https://www.mkt88.my/api/site-content";
  private static final int AD_HTTP_CONNECT_MS = 6000;
  private static final int AD_CONFIG_READ_MS = 10000;
  private static final int AD_IMAGE_READ_MS = 15000;
  private static final int MAX_AD_CONFIG_BYTES = 2 * 1024 * 1024;
  private static final int MAX_AD_IMAGE_BYTES = 8 * 1024 * 1024;
  private volatile boolean webViewReady = false;
  private AppUpdateManager appUpdateManager;
  private final Handler appHandler = new Handler(Looper.getMainLooper());
  private AdView bannerAd;
  private ImageView sponsoredAdView;
  private static final String HOME_URL = "https://www.mkt88.my/app";
  private boolean stalePageRecoveryStarted = false;
  private boolean homeClassRepairSent = false;
  private volatile boolean adsInitializationStarted = false;
  private volatile boolean adsInitialized = false;
  private volatile boolean sponsoredAdCheckStarted = false;
  private volatile boolean sponsoredAdShown = false;

  private static final class SponsoredAd {
    final Bitmap bitmap;
    final String link;

    SponsoredAd(Bitmap bitmap, String link) {
      this.bitmap = bitmap;
      this.link = link;
    }
  }

  private final class MktWebViewClient extends BridgeWebViewClient {
    MktWebViewClient(Bridge bridge) {
      super(bridge);
    }

    private static boolean isAppHost(Uri url) {
      String host = url.getHost();
      return "https".equalsIgnoreCase(url.getScheme())
          && ("mkt88.my".equals(host) || "www.mkt88.my".equals(host));
    }

    @Override
    public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
      if (isAppHost(request.getUrl())) return false;
      return super.shouldOverrideUrlLoading(view, request);
    }

    @Override
    @SuppressWarnings("deprecation")
    public boolean shouldOverrideUrlLoading(WebView view, String url) {
      if (isAppHost(Uri.parse(url))) return false;
      return super.shouldOverrideUrlLoading(view, url);
    }

    /**
     * A crashed WebView renderer leaves the Activity alive but shows a blank,
     * unresponsive page. Users previously had to force-close the app. Recreate
     * the single Activity instead, which runs loadFreshHome() and restores a
     * working page automatically.
     */
    @Override
    public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
      if (!isFinishing()) appHandler.postDelayed(MainActivity.this::recreate, 250);
      return true;
    }

  }

  /**
   * Retry delays for a banner that failed to load, then a steady 10-minute retry.
   *
   * AdMob answers "no ad" for a brand-new app much more often than it fills, and the
   * old code gave up for the whole session on the first empty answer - so the app
   * could show nothing all evening even though ads were working. The view is now
   * kept alive and asked again instead of being destroyed.
   */
  private static final long[] AD_RETRY_MS = { 30_000L, 60_000L, 120_000L, 300_000L, 600_000L };
  private int adAttempts = 0;

  @Override
  public void onCreate(Bundle savedInstanceState) {
    SplashScreen splashScreen = SplashScreen.installSplashScreen(this);
    splashScreen.setKeepOnScreenCondition(() -> !webViewReady);

    super.onCreate(savedInstanceState);
    // The app's original default: keep the display awake while MKT88 is open.
    // The Settings switch can clear this through the web/native bridge.
    applyKeepScreenOn(true);
    showSplashBackground();
    configureWebView();
    loadFreshHome();
    checkForAppUpdate();
    startWebViewReadyCheck();
    installResultBridge();
    registerBackCallback();

    // Keep the launch logo up until the page has actually painted.
    // WebViewReadyCheck below releases it as soon as the page has real content,
    // which normally happens well before this delay. The delay is only a safety
    // net: without it, a page that never loads would leave the app sitting on
    // the logo forever. It used to be 1500ms, which dropped the logo onto the
    // bare red backdrop about a second before the page appeared.
    appHandler.postDelayed(this::markWebViewReady, 15000);
    // Prefer the banner configured in the website admin's Bottom slot. AdMob
    // is initialized only when that slot is disabled or cannot be loaded.
    appHandler.post(this::loadSponsoredBannerOrAds);
  }

  @Override
  public void onStart() {
    super.onStart();
    // Do not clear the WebView cache here. The website sends no-cache for live
    // data, while static assets should stay cached for a fast app.
  }

  @Override
  public void onNewIntent(Intent intent) {
    super.onNewIntent(intent);
    setIntent(intent);
    loadFreshHome();
  }

  @Override
  public void onResume() {
    super.onResume();
    if (adsInitialized && bannerAd == null && !isFinishing()) createBannerAd();
    if (bannerAd != null) bannerAd.resume();
  }

  @Override
  public void onPause() {
    if (bannerAd != null) bannerAd.pause();
    super.onPause();
  }

  @Override
  public void onDestroy() {
    appHandler.removeCallbacksAndMessages(null);
    if (sponsoredAdView != null) {
      sponsoredAdView.setOnClickListener(null);
      sponsoredAdView.setImageDrawable(null);
      ViewGroup parent = (ViewGroup) sponsoredAdView.getParent();
      if (parent != null) parent.removeView(sponsoredAdView);
      sponsoredAdView = null;
    }
    sponsoredAdShown = false;
    if (bannerAd != null) {
      bannerAd.destroy();
      bannerAd = null;
    }
    super.onDestroy();
  }

  /**
   * Where the page says it is, for the back key.
   *
   * "home"  - the app's own first screen is open, so back may leave the app.
   * "page"  - a results page is open, so back should show the first screen.
   * "none"  - the page does not carry the hooks (an older cached copy), in which
   *           case the key keeps its old behaviour instead of doing nothing.
   */
  private static final String JS_BACK_STATE =
      "(function(){try{"
      + "if(!window.__mktAtHome||!window.__mktGoHome)return 'none';"
      + "return window.__mktAtHome()?'home':'page';"
      + "}catch(e){return 'none';}})()";
  private static final String JS_GO_HOME =
      "(function(){try{window.__mktGoHome&&window.__mktGoHome();}catch(e){}})()";
  private static final String APP_HOME_URL = "https://www.mkt88.my/app";
  private static final String JS_PAGE_STATE =
      "(function(){try{"
      + "var h=document.querySelector('.mkt-app-home');"
      + "var d=h?getComputedStyle(h).display:'none';"
      + "var t=h?(h.innerText||'').trim().length:0;"
      + "var r=typeof window.__mktGoHome==='function'?1:0;"
      + "return [document.readyState,h?1:0,d,t,r].join('|');"
      + "}catch(e){return 'error|0|none|0|0';}})()";
  private static final String JS_REPAIR_HOME_CLASS =
      "(function(){try{document.body.classList.add('mkt-in-app','mkt-home-open');"
      + "return document.body.className;}catch(e){return '';}})()";

  /**
   * The phone's back key always lands on the app's own first screen.
   *
   * Capacitor has no back handling of its own here, so the key used to close the
   * app from whatever page was open. The page reports which screen it is on: on
   * the first screen the key leaves the app, and anywhere else it asks the page
   * to show that screen first (asked for 14 Oct 2026).
   */
  /**
   * One handler for both back systems.
   *
   * Android 13+ delivers back through OnBackInvokedCallback once it is enabled
   * in the manifest, and from Android 15 (apps targeting 35+) that is the only
   * path - onBackPressed() is not called any more, so the key closed the app
   * instead of showing the first screen (reported 17 Oct 2026). The legacy
   * override stays for phones below 13.
   */
  private void handleBack() {
    WebView webView = getBridge() != null ? getBridge().getWebView() : null;
    if (webView == null) {
      finish();
      return;
    }
    try {
      webView.evaluateJavascript(JS_BACK_STATE, value -> {
        String state = value == null ? "" : value;
        if (state.contains("page")) {
          webView.evaluateJavascript(JS_GO_HOME, null);
        } else if (state.contains("home")) {
          // Already on the first screen: this is the press that leaves the app.
          finish();
        } else {
          // No hooks yet (still loading, or an old cached copy). Go to the
          // first screen - back should never be what closes the app.
          webView.evaluateJavascript(
              "(function(){try{location.href=" + org.json.JSONObject.quote(APP_HOME_URL) + ";}catch(e){}})()",
              null);
        }
      });
    } catch (Exception ignored) {
      finish();
    }
  }

  /** Android 13+: register the callback the system uses instead of onBackPressed. */
  private void registerBackCallback() {
    if (Build.VERSION.SDK_INT >= 33) {
      getOnBackInvokedDispatcher().registerOnBackInvokedCallback(
          android.window.OnBackInvokedDispatcher.PRIORITY_DEFAULT, this::handleBack);
    }
  }

  @Override
  public void onBackPressed() {
    handleBack();
  }

  /**
   * Fill behind the transparent WebView after the launch screen goes away.
   *
   * This used to be R.drawable.splash_screen, which draws the same logo as the
   * launch screen - so people saw the logo, then saw it again a moment later.
   * A flat brand-red fill keeps the same look without repeating the artwork.
   */
  private void showSplashBackground() {
    View root = findViewById(android.R.id.content);
    if (root != null) {
      root.setBackgroundColor(getColor(R.color.splashBackground));
    }
  }

  /** Hold or release the Android window flag used by the Keep screen on setting. */
  private void applyKeepScreenOn(boolean keepOn) {
    if (keepOn) {
      getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
    } else {
      getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
    }
  }

  /** Google Play in-app update: Play-installed users update directly in the app. */
  private void checkForAppUpdate() {
    try {
      if (appUpdateManager == null) appUpdateManager = AppUpdateManagerFactory.create(this);
      appUpdateManager.getAppUpdateInfo().addOnSuccessListener(info -> {
        if (info.updateAvailability() == UpdateAvailability.UPDATE_AVAILABLE
            && info.isUpdateTypeAllowed(AppUpdateType.IMMEDIATE)) {
          try {
            appUpdateManager.startUpdateFlowForResult(
                info,
                this,
                AppUpdateOptions.newBuilder(AppUpdateType.IMMEDIATE).build(),
                APP_UPDATE_REQUEST
            );
          } catch (Exception ignored) {
            // Update check must never block the live results.
          }
        }
      });
    } catch (Exception ignored) {
      // Sideloaded APKs simply do not receive Play updates.
    }
  }
  private void configureWebView() {
    WebView webView = getBridge() != null ? getBridge().getWebView() : null;
    if (webView == null) return;
    if (getBridge() != null) {
      getBridge().setWebViewClient(new MktWebViewClient(getBridge()));
    }

    webView.setBackgroundColor(Color.TRANSPARENT);
    webView.setVisibility(View.VISIBLE);
    webView.setLayerType(View.LAYER_TYPE_HARDWARE, null);
    webView.setOverScrollMode(View.OVER_SCROLL_NEVER);
    webView.setHorizontalScrollBarEnabled(false);
    webView.setVerticalScrollBarEnabled(false);
    webView.setScrollbarFadingEnabled(true);

    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      try {
        webView.setRendererPriorityPolicy(WebView.RENDERER_PRIORITY_IMPORTANT, true);
      } catch (Exception ignored) {
        // not fatal on devices that do not support renderer priority
      }
    }

    WebSettings settings = webView.getSettings();
    settings.setJavaScriptEnabled(true);
    settings.setDomStorageEnabled(true);
    settings.setDatabaseEnabled(true);
    settings.setLoadsImagesAutomatically(true);
    settings.setBlockNetworkImage(false);
    settings.setCacheMode(WebSettings.LOAD_DEFAULT);
    settings.setSupportZoom(false);
    settings.setBuiltInZoomControls(false);
    settings.setDisplayZoomControls(false);
    settings.setMediaPlaybackRequiresUserGesture(true);
    // Respect the phone's system text size. Result cards use responsive
    // min-widths and horizontal table scrolling, so accessibility must win over
    // forcing web text back to 100%.

    // Used by the website to disable AdSense inside the Android app and avoid
    // mixing web ads with the app's AdMob ads.
    String ua = settings.getUserAgentString();
    if (ua != null && !ua.contains("MKT88Android")) {
      settings.setUserAgentString(ua + " MKT88Android");
    }
  }

  /**
   * Start each launcher tap from a clean home page.
   *
   * Android's singleTask activity keeps the WebView and its previous URL alive
   * between launches. That is why the first open could resume an old page or an
   * old cached bundle, while closing the app and opening it again appeared to
   * fix it. The unique query forces a network document while static assets stay
   * cached. Clearing the whole WebView cache here left the first tap racing a
   * five-second no-cache window, which could leave the game document parsed but
   * never interactive.
   */
  private void loadFreshHome() {
    WebView webView = getBridge() != null ? getBridge().getWebView() : null;
    if (webView == null) return;
    stalePageRecoveryStarted = false;
    homeClassRepairSent = false;
    try {
      webView.getSettings().setCacheMode(WebSettings.LOAD_DEFAULT);
      webView.stopLoading();
      webView.clearHistory();
      webView.loadUrl(HOME_URL + "?appLaunch=" + System.currentTimeMillis());
    } catch (Exception ignored) {
      // A failed cache/history reset must not stop the app from opening.
    }
  }

  /**
   * The admin's Bottom slot wins over AdMob. The public site-content endpoint
   * is the same source the website uses, so an enabled image + link appears at
   * the bottom of every app screen. If the slot is off or unusable, AdMob runs
   * exactly as before.
   */
  private void loadSponsoredBannerOrAds() {
    if (isFinishing() || sponsoredAdCheckStarted || sponsoredAdShown || bannerAd != null) return;
    sponsoredAdCheckStarted = true;
    new Thread(() -> {
      SponsoredAd ad = null;
      try {
        ad = fetchSponsoredAd();
      } catch (Exception e) {
        Log.w(AD_DIAG_TAG, "Backend Bottom ad check failed", e);
      }
      final SponsoredAd resolved = ad;
      runOnUiThread(() -> {
        if (isFinishing() || isDestroyed()) return;
        if (resolved != null) {
          showSponsoredAd(resolved);
        } else {
          Log.i(AD_DIAG_TAG, "No usable backend Bottom ad; falling back to AdMob");
          initializeAds();
        }
      });
    }, "mkt-bottom-ad").start();
  }

  private SponsoredAd fetchSponsoredAd() throws Exception {
    byte[] body = downloadAdBytes(SITE_CONTENT_URL, MAX_AD_CONFIG_BYTES, AD_CONFIG_READ_MS, true);
    org.json.JSONObject root = new org.json.JSONObject(new String(body, StandardCharsets.UTF_8));
    org.json.JSONObject ads = root.optJSONObject("ads");
    org.json.JSONObject direct = ads != null ? ads.optJSONObject("direct") : null;
    if (direct == null) return null;
    org.json.JSONObject bottom = direct.optJSONObject("bottom");
    if (bottom == null) bottom = direct.optJSONObject("top");
    if (bottom == null || !bottom.optBoolean("enabled", false)) return null;

    String image = bottom.optString("image", "").trim();
    if (image.isEmpty()) return null;
    URL imageUrl = new URL(new URL(SITE_CONTENT_URL), image);
    if (!"https".equalsIgnoreCase(imageUrl.getProtocol())) {
      Log.w(AD_DIAG_TAG, "Backend Bottom ad image is not HTTPS; falling back to AdMob");
      return null;
    }

    byte[] imageBytes = downloadAdBytes(imageUrl.toString(), MAX_AD_IMAGE_BYTES, AD_IMAGE_READ_MS, false);
    Bitmap bitmap = decodeAdBitmap(imageBytes);
    if (bitmap == null) return null;
    Log.i(AD_DIAG_TAG, "Backend Bottom ad ready; image=" + bitmap.getWidth() + "x" + bitmap.getHeight());
    return new SponsoredAd(bitmap, bottom.optString("link", "").trim());
  }

  private byte[] downloadAdBytes(String address, int maxBytes, int readTimeoutMs, boolean noCache) throws IOException {
    HttpURLConnection connection = null;
    try {
      connection = (HttpURLConnection) new URL(address).openConnection();
      connection.setConnectTimeout(AD_HTTP_CONNECT_MS);
      connection.setReadTimeout(readTimeoutMs);
      connection.setInstanceFollowRedirects(true);
      connection.setRequestProperty("Accept", "application/json, image/*, */*");
      if (noCache) {
        connection.setUseCaches(false);
        connection.setRequestProperty("Cache-Control", "no-cache");
      }
      int status = connection.getResponseCode();
      if (status < 200 || status >= 300) throw new IOException("HTTP " + status);
      int declared = connection.getContentLength();
      if (declared > maxBytes) throw new IOException("Response too large: " + declared);
      try (InputStream input = connection.getInputStream(); ByteArrayOutputStream output = new ByteArrayOutputStream()) {
        byte[] buffer = new byte[8192];
        int total = 0;
        int count;
        while ((count = input.read(buffer)) != -1) {
          total += count;
          if (total > maxBytes) throw new IOException("Response exceeded " + maxBytes + " bytes");
          output.write(buffer, 0, count);
        }
        return output.toByteArray();
      }
    } finally {
      if (connection != null) connection.disconnect();
    }
  }

  private Bitmap decodeAdBitmap(byte[] data) {
    if (data == null || data.length == 0) return null;
    BitmapFactory.Options bounds = new BitmapFactory.Options();
    bounds.inJustDecodeBounds = true;
    BitmapFactory.decodeByteArray(data, 0, data.length, bounds);
    if (bounds.outWidth <= 0 || bounds.outHeight <= 0) return null;
    int sample = 1;
    while (bounds.outWidth / sample > 2160 || bounds.outHeight / sample > 2160) sample *= 2;
    BitmapFactory.Options options = new BitmapFactory.Options();
    options.inSampleSize = sample;
    options.inPreferredConfig = Bitmap.Config.ARGB_8888;
    return BitmapFactory.decodeByteArray(data, 0, data.length, options);
  }

  private void showSponsoredAd(SponsoredAd ad) {
    ViewGroup root = findViewById(android.R.id.content);
    if (root == null) {
      Log.w(AD_DIAG_TAG, "Backend Bottom ad could not attach; falling back to AdMob");
      initializeAds();
      return;
    }
    ImageView view = new ImageView(this);
    view.setAdjustViewBounds(true);
    view.setScaleType(ImageView.ScaleType.FIT_CENTER);
    view.setBackgroundColor(Color.WHITE);
    int screenHeight = getResources().getDisplayMetrics().heightPixels;
    int maxHeight = Math.max(dpToPx(80), Math.round(screenHeight * 0.28f));
    view.setMaxHeight(maxHeight);
    view.setImageBitmap(ad.bitmap);
    view.setContentDescription("Advertisement");
    if (isWebLink(ad.link)) {
      view.setClickable(true);
      view.setOnClickListener(v -> openSponsoredLink(ad.link));
    }
    view.addOnLayoutChangeListener((v, left, top, right, bottom, oldLeft, oldTop, oldRight, oldBottom) -> {
      int height = bottom - top;
      if (height > 0 && sponsoredAdView == v && !isFinishing()) setWebViewBottomPaddingPx(height);
    });
    FrameLayout.LayoutParams params = new FrameLayout.LayoutParams(
        FrameLayout.LayoutParams.MATCH_PARENT,
        FrameLayout.LayoutParams.WRAP_CONTENT,
        Gravity.BOTTOM
    );
    root.addView(view, params);
    sponsoredAdView = view;
    sponsoredAdShown = true;
    Log.i(AD_DIAG_TAG, "Showing backend Bottom ad instead of AdMob");
  }

  private boolean isWebLink(String link) {
    if (link == null || link.isEmpty()) return false;
    Uri uri = Uri.parse(link);
    String scheme = uri.getScheme();
    return ("https".equalsIgnoreCase(scheme) || "http".equalsIgnoreCase(scheme))
        && uri.getHost() != null
        && !uri.getHost().isEmpty();
  }

  private void openSponsoredLink(String link) {
    if (!isWebLink(link)) return;
    try {
      startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(link)));
    } catch (Exception e) {
      Log.w(AD_DIAG_TAG, "Could not open backend Bottom ad link", e);
    }
  }

  private int dpToPx(int dp) {
    return Math.round(dp * getResources().getDisplayMetrics().density);
  }

  private void initializeAds() {
    Log.i(AD_DIAG_TAG, "initializeAds called; bannerAd=" + (bannerAd != null)
        + "; started=" + adsInitializationStarted
        + "; initialized=" + adsInitialized
        + "; finishing=" + isFinishing());
    if (bannerAd != null || sponsoredAdShown || isFinishing() || adsInitializationStarted) return;
    adsInitializationStarted = true;
    try {
      MobileAds.initialize(this, initializationStatus -> {
        StringBuilder adapters = new StringBuilder();
        for (Map.Entry<String, AdapterStatus> entry
            : initializationStatus.getAdapterStatusMap().entrySet()) {
          if (adapters.length() > 0) adapters.append(", ");
          adapters.append(entry.getKey())
              .append('=')
              .append(entry.getValue().getInitializationState());
        }
        Log.i(AD_DIAG_TAG, "MobileAds initialization complete: " + adapters);
        adsInitialized = true;
        runOnUiThread(this::createBannerAd);
      });
      appHandler.postDelayed(this::retryAdsInitializationIfNeeded, 15000);
    } catch (Exception e) {
      adsInitializationStarted = false;
      Log.e(AD_DIAG_TAG, "MobileAds.initialize failed", e);
      appHandler.postDelayed(this::initializeAds, AD_RETRY_MS[0]);
      // Ad failure must never stop the results app from working.
    }
  }

  private void retryAdsInitializationIfNeeded() {
    if (isFinishing() || adsInitialized || bannerAd != null) return;
    Log.w(AD_DIAG_TAG, "MobileAds initialization still incomplete after 15s; retrying");
    adsInitializationStarted = false;
    initializeAds();
  }

  private void createBannerAd() {
    Log.i(AD_DIAG_TAG, "createBannerAd called");
    if (bannerAd != null || sponsoredAdShown || isFinishing()) {
      Log.i(AD_DIAG_TAG, "createBannerAd skipped; bannerAd=" + (bannerAd != null)
          + "; finishing=" + isFinishing());
      return;
    }

    ViewGroup root = findViewById(android.R.id.content);
    if (root == null) {
      Log.e(AD_DIAG_TAG, "createBannerAd failed: root view is null");
      appHandler.postDelayed(this::createBannerAd, 500);
      return;
    }

    bannerAd = new AdView(this);
    bannerAd.setAdUnitId(getString(R.string.admob_banner_unit_id));
    Log.i(AD_DIAG_TAG, "Banner unit=" + getString(R.string.admob_banner_unit_id));
    bannerAd.setAdSize(AdSize.BANNER);
    bannerAd.setAlpha(0f);

    FrameLayout.LayoutParams params = new FrameLayout.LayoutParams(
        FrameLayout.LayoutParams.MATCH_PARENT,
        FrameLayout.LayoutParams.WRAP_CONTENT,
        Gravity.BOTTOM
    );
    root.addView(bannerAd, params);

    bannerAd.setAdListener(new AdListener() {
      @Override
      public void onAdLoaded() {
        Log.i(AD_DIAG_TAG, "onAdLoaded");
        if (bannerAd == null) return;
        adAttempts = 0;
        setWebViewBottomPadding(60);
        bannerAd.animate().alpha(1f).setDuration(200).start();
      }

      @Override
      public void onAdFailedToLoad(LoadAdError adError) {
        Log.w(AD_DIAG_TAG, "onAdFailedToLoad code=" + adError.getCode()
            + "; domain=" + adError.getDomain()
            + "; message=" + adError.getMessage());
        if (bannerAd == null || isFinishing()) return;
        long delay = AD_RETRY_MS[Math.min(adAttempts, AD_RETRY_MS.length - 1)];
        adAttempts++;
        appHandler.postDelayed(MainActivity.this::reloadBanner, delay);
      }
    });

    requestBannerAd();
  }

  private void requestBannerAd() {
    if (bannerAd == null || isFinishing()) return;
    try {
      Log.i(AD_DIAG_TAG, "Banner AdView.loadAd called");
      bannerAd.loadAd(new AdRequest.Builder().build());
    } catch (Exception e) {
      long delay = AD_RETRY_MS[Math.min(adAttempts, AD_RETRY_MS.length - 1)];
      adAttempts++;
      Log.e(AD_DIAG_TAG, "Banner AdView.loadAd failed; retry in " + delay + "ms", e);
      appHandler.postDelayed(this::reloadBanner, delay);
    }
  }

  /** Ask AdMob again. The view is reused, so nothing flickers when it does fill. */
  private void reloadBanner() {
    if (bannerAd == null || isFinishing()) return;
    Log.i(AD_DIAG_TAG, "reloadBanner attempt=" + adAttempts);
    requestBannerAd();
  }

  private void removeBannerAd() {
    setWebViewBottomPadding(0);
    if (bannerAd == null) return;
    ViewGroup parent = (ViewGroup) bannerAd.getParent();
    if (parent != null) parent.removeView(bannerAd);
    bannerAd.destroy();
    bannerAd = null;
  }

  private void setWebViewBottomPadding(int dp) {
    setWebViewBottomPaddingPx(dpToPx(dp));
  }

  private void setWebViewBottomPaddingPx(int px) {
    WebView webView = getBridge() != null ? getBridge().getWebView() : null;
    if (webView == null) return;
    webView.setPadding(0, 0, 0, Math.max(0, px));
    webView.setClipToPadding(false);
  }

  private void startWebViewReadyCheck() {
    appHandler.postDelayed(new WebViewReadyCheck(), 250);
  }

  private void markWebViewReady() {
    if (webViewReady) return;
    webViewReady = true;
    Log.i(AD_DIAG_TAG, "markWebViewReady; bannerAd=" + (bannerAd != null));
  }

  private boolean isPageReady(String value) {
    if (value == null) return false;
    String clean = value.replace("\"", "");
    String[] parts = clean.split("\\|", -1);
    if (parts.length < 4) return false;

    try {
      int homePresent = Integer.parseInt(parts[1].trim());
      int homeTextLength = Integer.parseInt(parts[3].trim());
      int homeInteractive = parts.length >= 5 ? Integer.parseInt(parts[4].trim()) : 1;
      // The website header alone is not a usable app screen. Keep the launch
      // logo up until the actual home tiles are present, visible and hydrated.
      return "complete".equals(parts[0].trim())
          && homePresent == 1
          && !"none".equals(parts[2].trim())
          && homeTextLength >= 20
          && homeInteractive == 1;
    } catch (NumberFormatException ignored) {
      return false;
    }
  }

  /**
   * Old WebView/Service Worker data can keep serving HTML from an older site
   * build. Its static scripts then 404, React cannot hydrate, and only the top
   * header is painted. The old page is still running enough JavaScript for us
   * to unregister its workers and clear Cache Storage, so do that once and load
   * the current page again. Local favourites and settings are not touched.
   */
  private void recoverFromStalePage(WebView webView) {
    if (stalePageRecoveryStarted) return;
    stalePageRecoveryStarted = true;
    String target = HOME_URL + "?appRecovery=" + System.currentTimeMillis();
    String js =
        "(function(){var done=false;function go(){if(done)return;done=true;"
        + "location.replace(" + org.json.JSONObject.quote(target) + ");}"
        + "var jobs=[];"
        + "try{if(navigator.serviceWorker)jobs.push(navigator.serviceWorker.getRegistrations()"
        + ".then(function(rs){return Promise.all(rs.map(function(r){return r.unregister();}));}));}catch(e){}"
        + "try{if(window.caches)jobs.push(caches.keys().then(function(keys){"
        + "return Promise.all(keys.map(function(k){return caches.delete(k);}));}));}catch(e){}"
        + "Promise.all(jobs).then(go,go);setTimeout(go,1200);})()";
    webView.evaluateJavascript(js, null);
  }

  private final class WebViewReadyCheck implements Runnable {
    @Override
    public void run() {
      if (webViewReady) return;

      WebView webView = getBridge() != null ? getBridge().getWebView() : null;
      String url = webView != null ? webView.getUrl() : null;

      if (webView == null || url == null || !url.startsWith("https://www.mkt88.my")
          || webView.getProgress() < 20) {
        appHandler.postDelayed(this, 250);
        return;
      }

      try {
        webView.evaluateJavascript(JS_PAGE_STATE, value -> {
          if (isPageReady(value)) {
            markWebViewReady();
            return;
          }
          String clean = value == null ? "" : value.replace("\"", "");
          String[] parts = clean.split("\\|", -1);
          if (parts.length >= 4 && !"loading".equals(parts[0].trim())) {
            if ("0".equals(parts[1].trim())) {
              recoverFromStalePage(webView);
            } else if (!homeClassRepairSent && "none".equals(parts[2].trim())) {
              homeClassRepairSent = true;
              webView.evaluateJavascript(JS_REPAIR_HOME_CLASS, null);
            }
          }
          appHandler.postDelayed(WebViewReadyCheck.this, 250);
        });
      } catch (Exception ignored) {
        appHandler.postDelayed(this, 250);
      }
    }
  }

  /**
   * Lets the page read result sites that refuse a browser request.
   *
   * Perdana 4D publishes its results on one page that sends no CORS headers and
   * refuses our server's address, so neither the website nor the server can read
   * it. The phone is not refused, so this runs the request natively and hands
   * the page body back to the web code. Only the Perdana host is allowed.
   */
  private void installResultBridge() {
    WebView webView = getBridge() != null ? getBridge().getWebView() : null;
    if (webView == null) return;
    webView.addJavascriptInterface(new Object() {
      @android.webkit.JavascriptInterface
      public void setKeepScreenOn(final boolean on) {
        appHandler.post(() -> applyKeepScreenOn(on));
      }

      /**
       * Open an ordinary app page through the shell.
       *
       * A main document can remain in the loading state forever in WebView.
       * loadUrl() starts from a clean navigation instead of waiting for that
       * request, and stopping the old load prevents it from taking the new page
       * down with it.
       */
      @android.webkit.JavascriptInterface
      public void navigate(final String url) {
        appHandler.post(() -> {
          try {
            String target = normalizeAppUrl(url);
            if (target.isEmpty()) return;
            webView.stopLoading();
            webView.loadUrl(target);
            webView.invalidate();
          } catch (Exception ignored) {
            // The ordinary href remains available if native navigation fails.
          }
        });
      }

      /**
       * Reload the selected game from native code.
       *
       * The web page's in-place refresh depends on React being alive. When the
       * WebView has painted a stalled LIVE RESULTS page, that JavaScript state
       * may never run. Reloading through WebView cancels the stalled request
       * and starts one fresh document without immediately reloading it again.
       */
      @android.webkit.JavascriptInterface
      public void refresh(final String url) {
        appHandler.post(() -> {
          try {
            String current = webView.getUrl();
            String target = normalizeAppUrl(url);
            if (target.isEmpty() || target.equals(current)) {
              webView.stopLoading();
              webView.reload();
            } else {
              webView.stopLoading();
              webView.loadUrl(target);
            }
            webView.invalidate();
            appHandler.postDelayed(webView::invalidate, 250);
          } catch (Exception ignored) {
            // The ordinary link remains as the web-side fallback.
          }
        });
      }

      @android.webkit.JavascriptInterface
      public void get(final String url, final String id) {
        new Thread(() -> {
          String body = "";
          java.net.HttpURLConnection conn = null;
          try {
            java.net.URL u = new java.net.URL(url);
            String host = u.getHost() == null ? "" : u.getHost().toLowerCase();
            if (!"www.perdana4d.com".equals(host) && !"perdana4d.com".equals(host)) {
              postResult(webView, id, "");
              return;
            }
            conn = (java.net.HttpURLConnection) u.openConnection();
            conn.setRequestProperty("User-Agent", "Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36");
            conn.setRequestProperty("Accept", "text/html,*/*");
            conn.setConnectTimeout(15000);
            conn.setReadTimeout(15000);
            conn.setInstanceFollowRedirects(false);
            int status = conn.getResponseCode();
            if (status < 200 || status >= 300) {
              postResult(webView, id, "");
              return;
            }
            if (status >= 200 && status < 300) {
              java.io.InputStream in = conn.getInputStream();
              java.io.ByteArrayOutputStream out = new java.io.ByteArrayOutputStream();
              byte[] buf = new byte[8192];
              int n;
              int total = 0;
              while ((n = in.read(buf)) > 0) {
                total += n;
                if (total > MAX_RESULT_BYTES) {
                  out.reset();
                  body = "";
                  break;
                }
                out.write(buf, 0, n);
              }
              in.close();
              if (total <= MAX_RESULT_BYTES) body = out.toString("UTF-8");
            }
          } catch (Exception ignored) {
            // the page simply keeps whatever it already shows
          } finally {
            if (conn != null) conn.disconnect();
          }
          postResult(webView, id, body);
        }).start();
      }
    }, "mktNative");
  }

  private String normalizeAppUrl(String url) {
    String target = url == null ? "" : url.trim();
    if (target.startsWith("/")) target = "https://www.mkt88.my" + target;
    else if (!target.isEmpty() && !target.startsWith("https://")) return "";
    Uri parsed = Uri.parse(target);
    String host = parsed.getHost() == null ? "" : parsed.getHost().toLowerCase();
    if (!"https".equals(parsed.getScheme())
        || (!"mkt88.my".equals(host) && !"www.mkt88.my".equals(host))) {
      return "";
    }
    return parsed.toString();
  }

  private void postResult(final WebView webView, final String id, final String body) {
    final String js = "window.__mktNative && window.__mktNative.result("
        + org.json.JSONObject.quote(id) + "," + org.json.JSONObject.quote(body) + ")";
    webView.post(() -> webView.evaluateJavascript(js, null));
  }
}
