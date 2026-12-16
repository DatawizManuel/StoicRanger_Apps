# The web app calls these methods by name through addJavascriptInterface.
-keepclassmembers class at.stoicranger.comms.MainActivity$Bridge {
    @android.webkit.JavascriptInterface <methods>;
}
-keepattributes JavascriptInterface
