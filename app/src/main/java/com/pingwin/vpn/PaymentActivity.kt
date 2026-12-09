package com.pingwin.vpn

import android.annotation.SuppressLint
import android.content.Intent
import android.graphics.Color
import android.net.Uri
import android.os.Bundle
import android.view.ViewGroup
import android.webkit.CookieManager
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.Button
import android.widget.LinearLayout
import android.widget.ProgressBar
import android.widget.TextView
import androidx.activity.ComponentActivity
import androidx.lifecycle.lifecycleScope
import kotlinx.coroutines.launch
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.coroutines.delay
import org.json.JSONObject
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat

/** Isolated provider surface: no Viht JavaScript interface, owner token or account cookies. */
class PaymentActivity : ComponentActivity() {
    private lateinit var payment: WebView
    private var formFailed = false
    private var externalLaunched = false
    private var returnLogged = false
    private fun report(event: String, reason: String? = null) {
        AndroidPaymentTelemetry.showEvent(this, intent.getStringExtra("paymentAttempt").orEmpty(),
            intent.getLongExtra("paymentEpoch", -1), event, reason)
    }
    private fun reportReturn() {
        if (!returnLogged) { returnLogged = true; report("returned") }
    }
    private var loadWarning: Runnable? = null
    companion object {
        fun isPaymentEntry(value: String): Boolean = PlategaCheckout.isEntry(value)
    }

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val url = intent.getStringExtra("paymentUrl") ?: ""
        if (!PlategaCheckout.isEntry(url)) { finish(); return }
        val providerUrl = url.replaceFirst(
            Regex("^https://pay[.]platega[.]io(?=[:/])"), "https://payment.platega.com"
        )
        var currentUrl = providerUrl
        val label = intent.getStringExtra("paymentLabel") ?: ""
        val root = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL; setBackgroundColor(Color.parseColor("#0c1521")) }
        val header = LinearLayout(this).apply { setPadding(20, 8, 12, 8); gravity = android.view.Gravity.CENTER_VERTICAL; minimumHeight = (56 * resources.displayMetrics.density).toInt() }
        header.addView(TextView(this).apply { text = "Оплата · Платега"; textSize = 18f; setTextColor(Color.WHITE) }, LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f))
        header.addView(Button(this).apply { text = "Закрыть"; setOnClickListener { finish() } })
        root.addView(header)
        val progress = ProgressBar(this, null, android.R.attr.progressBarStyleHorizontal)
        root.addView(progress, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, 5))
        val message = TextView(this).apply { setTextColor(Color.LTGRAY); textSize = 13f; setPadding(20, 4, 20, 4) }
        root.addView(message)
        val external = Button(this).apply {
            text = "Открыть оплату в браузере"
            visibility = android.view.View.GONE
            setOnClickListener {
                runCatching { startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(currentUrl)).addCategory(Intent.CATEGORY_BROWSABLE)) }
                    .onSuccess { externalLaunched = true; returnLogged = false }
                    .onFailure { report("handoff_failed", "browser_unavailable"); message.text = "Браузер недоступен." }
            }
        }
        root.addView(external)
        fun submitCheckout() {
            loadWarning?.let { payment.removeCallbacks(it) }
            formFailed = false
            message.text = ""
            external.visibility = android.view.View.GONE
            progress.visibility = android.view.View.VISIBLE
            payment.loadUrl(currentUrl)
            loadWarning = Runnable {
                if (!formFailed) report("handoff_failed", "form_load_timeout")
                progress.visibility = android.view.View.GONE
                message.text = "Форма долго загружается. Нажмите здесь для повтора."
                external.visibility = android.view.View.VISIBLE
            }.also { payment.postDelayed(it, 8000) }
        }
        message.setOnClickListener {
            currentUrl = if (currentUrl == providerUrl) url else providerUrl
            submitCheckout()
        }
        payment = WebView(this).apply {
            setBackgroundColor(Color.WHITE)
            settings.apply {
                javaScriptEnabled = true; domStorageEnabled = true
                useWideViewPort = true; loadWithOverviewMode = true
                allowFileAccess = false; allowContentAccess = false
                mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
                safeBrowsingEnabled = true
            }
            CookieManager.getInstance().setAcceptThirdPartyCookies(this, true)
            webChromeClient = object : WebChromeClient() {
                override fun onProgressChanged(view: WebView?, value: Int) {
                    progress.progress = value
                    progress.visibility = if (value == 100) android.view.View.GONE else android.view.View.VISIBLE
                }
            }
            webViewClient = object : WebViewClient() {
                override fun shouldOverrideUrlLoading(view: WebView?, request: WebResourceRequest): Boolean {
                    val uri = request.url
                    if (uri.scheme == "https" && uri.host == "anviht.ru" && (uri.path == "/payment/android-return" || uri.path == "/lk/cabinet")) { reportReturn(); message.text = "Проверяем зачисление оплаты…"; return true }
                    if (uri.scheme == "https") return false
                    if (request.isForMainFrame) {
                        val parsed=if(uri.scheme=="intent") runCatching { Intent.parseUri(uri.toString(),Intent.URI_INTENT_SCHEME) }.getOrNull() else null
                        val target=parsed?.data ?: uri
                        val fallback=parsed?.getStringExtra("browser_fallback_url")
                        val bankPackage=parsed?.getPackage()?.takeIf { BankLinkPolicy.safePackage(it) }
                        if (BankLinkPolicy.supportedScheme(target.scheme) || (bankPackage!=null && BankLinkPolicy.safeFallback(target.toString()))) {
                            // Never forward incoming components, selectors, actions or permission flags.
                            runCatching { startActivity(Intent(Intent.ACTION_VIEW,target).addCategory(Intent.CATEGORY_BROWSABLE).apply { if(bankPackage!=null)setPackage(bankPackage) }) }
                                .onSuccess { externalLaunched = true; returnLogged = false }
                                .onFailure {
                                    report("handoff_failed", "bank_app_unavailable")
                                    if (BankLinkPolicy.safeFallback(fallback)) { view?.loadUrl(fallback!!); message.text="Приложение банка не найдено. Открыта веб-страница подтверждения." }
                                    else message.text="Приложение банка недоступно. Выберите другой способ оплаты."
                                }
                        } else if (BankLinkPolicy.safeFallback(fallback)) view?.loadUrl(fallback!!)
                        else message.text="Эта ссылка не поддерживается. Выберите другой способ подтверждения оплаты."
                    }
                    return true
                }
                override fun onPageFinished(view: WebView?, url: String?) {
                    if (!formFailed && url != null && PlategaCheckout.isEntry(url)) {
                        loadWarning?.let { view?.removeCallbacks(it) }
                    }
                }
                override fun onReceivedError(view: WebView?, request: WebResourceRequest?, error: android.webkit.WebResourceError?) {
                    if (request?.isForMainFrame == true) {
                        formFailed = true; loadWarning?.let { view?.removeCallbacks(it) }
                        report("handoff_failed", "form_load_error")
                        progress.visibility = android.view.View.GONE
                        message.text = "Не удалось загрузить оплату. Нажмите здесь для повтора или закройте окно."
                    }
                }
                override fun onReceivedHttpError(view: WebView?, request: WebResourceRequest?, error: android.webkit.WebResourceResponse?) {
                    if (request?.isForMainFrame == true) {
                        formFailed = true; loadWarning?.let { view?.removeCallbacks(it) }
                        report("handoff_failed", "form_http_error")
                        progress.visibility = android.view.View.GONE
                        message.text = "Платёжный сервис временно недоступен. Нажмите здесь, чтобы повторить."
                    }
                }
            }
        }
        root.addView(payment, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, 0, 1f))
        setContentView(root)
        ViewCompat.setOnApplyWindowInsetsListener(root) { view, insets ->
            val bars = insets.getInsets(WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout())
            val ime = insets.getInsets(WindowInsetsCompat.Type.ime())
            view.setPadding(bars.left, bars.top, bars.right, maxOf(bars.bottom, ime.bottom)); insets
        }
        // Confirmation comes from our authenticated API, never from provider page text.
        if (label.isNotBlank()) lifecycleScope.launch {
            while (!isFinishing && !isDestroyed) {
                val result = withContext(Dispatchers.IO) { AndroidCabinetApi.request(this@PaymentActivity, JSONObject()
                    .put("action", "app-payment-status").put("method", "POST")
                    .put("body", JSONObject().put("label", label))) }
                if (result.optBoolean("ok") && result.optJSONObject("data")?.optString("status") == "paid") {
                    finish(); break
                }
                delay(2000)
            }
        }
        if (savedInstanceState == null || payment.restoreState(savedInstanceState) == null) submitCheckout()
    }
    override fun onResume() {
        super.onResume()
        if (externalLaunched) { externalLaunched = false; reportReturn() }
    }
    override fun finish() {
        reportReturn()
        super.finish()
    }
    override fun onSaveInstanceState(outState: Bundle) { payment.saveState(outState); super.onSaveInstanceState(outState) }
    override fun onDestroy() { if (::payment.isInitialized) { loadWarning?.let { payment.removeCallbacks(it) }; payment.stopLoading(); payment.destroy() }; super.onDestroy() }
}
