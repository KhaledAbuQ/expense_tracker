package com.householdledger.expenses;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.graphics.*;
import android.os.Bundle;
import android.widget.RemoteViews;
import org.json.*;
import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.Locale;

/** Displays real device-saved quotes; opening the app refreshes the snapshot. */
public class GoldPriceWidgetProvider extends AppWidgetProvider {
    @Override public void onUpdate(Context c, AppWidgetManager m, int[] ids) { for (int id : ids) update(c, m, id); }
    @Override public void onAppWidgetOptionsChanged(Context c, AppWidgetManager m, int id, Bundle b) { update(c, m, id); }
    public static void updateAllWidgets(Context c) {
        AppWidgetManager m = AppWidgetManager.getInstance(c);
        for (int id : m.getAppWidgetIds(new ComponentName(c, GoldPriceWidgetProvider.class))) update(c, m, id);
    }
    private static void text(Canvas c, Paint p, String value, float x, float y, float size, int color) {
        p.setStyle(Paint.Style.FILL); p.setColor(color); p.setTextSize(size); c.drawText(value, x, y, p);
    }
    private static void update(Context c, AppWidgetManager m, int id) {
        JSONObject data;
        try { data = new JSONObject(c.getSharedPreferences(PocketExpensesWidgetProvider.PREFS_NAME, Context.MODE_PRIVATE).getString("gold_snapshot", "{}")); }
        catch (JSONException e) { data = new JSONObject(); }
        Bundle options = m.getAppWidgetOptions(id);
        int w = Math.min(600, Math.max(180, options.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH, 250)));
        int h = Math.min(400, Math.max(140, options.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_HEIGHT, 180)));
        Bitmap bitmap = Bitmap.createBitmap(w * 2, h * 2, Bitmap.Config.ARGB_8888);
        Canvas canvas = new Canvas(bitmap); canvas.scale(2, 2);
        Paint p = new Paint(Paint.ANTI_ALIAS_FLAG);
        p.setColor(0xfffff6df); canvas.drawRoundRect(0, 0, w, h, 22, 22, p);
        int ink = 0xff684709, muted = 0xff786846;
        String quoteBasis = "retail".equals(data.optString("basis")) ? "retail" : "spot";
        String title = "Gold 21k " + quoteBasis;
        text(canvas, p, title + " · JOD / g", 16, 25, 12, ink);
        double price = data.optDouble("price", 0);
        text(canvas, p, price > 0 ? String.format(Locale.US, "%.2f", price) : "Open app to load", 16, 56, price > 0 ? 28 : 18, ink);
        String updated = "Tap to open";
        try {
            SimpleDateFormat parser = new SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'", Locale.US);
            parser.setTimeZone(java.util.TimeZone.getTimeZone("UTC"));
            Date date = parser.parse(data.optString("fetchedAt"));
            if (date != null) updated = (System.currentTimeMillis() - date.getTime() > 86400000L ? "Stale · " : "Updated ") + new SimpleDateFormat("MMM d, HH:mm", Locale.US).format(date);
        } catch (Exception ignored) {}
        JSONArray raw = data.optJSONArray("history");
        java.util.ArrayList<JSONObject> rows = new java.util.ArrayList<>();
        long cutoff = System.currentTimeMillis() - 7L * 86400000;
        for (int i = 0; raw != null && i < raw.length(); i++) {
            JSONObject row = raw.optJSONObject(i);
            if (row != null && row.optLong("timestamp") >= cutoff && row.optDouble("price", 0) > 0) rows.add(row);
        }
        if (rows.size() >= 2) {
            double first = rows.get(0).optDouble("price"), last = rows.get(rows.size()-1).optDouble("price"), delta = last - first;
            text(canvas, p, String.format(Locale.US, "%+.2f (%+.2f%%) · saved / 7d", delta, delta / first * 100), 16, 76, 10, delta < 0 ? 0xffab4335 : 0xff197149);
            double low = Double.MAX_VALUE, high = -Double.MAX_VALUE;
            for (JSONObject row : rows) { low = Math.min(low, row.optDouble("price")); high = Math.max(high, row.optDouble("price")); }
            double spread = Math.max(high - low, .01), start = rows.get(0).optDouble("timestamp"), end = rows.get(rows.size()-1).optDouble("timestamp");
            Path path = new Path();
            for (int i = 0; i < rows.size(); i++) {
                float x = 16 + (float)((rows.get(i).optDouble("timestamp") - start) / Math.max(1, end-start)) * (w-32);
                float y = h-36 - (float)((rows.get(i).optDouble("price")-low)/spread) * (h-126);
                if (i == 0) path.moveTo(x,y); else path.lineTo(x,y);
            }
            p.setStyle(Paint.Style.STROKE); p.setStrokeWidth(2); p.setColor(0xffa57518); canvas.drawPath(path,p);
        } else text(canvas, p, price > 0 ? "Building price history…" : "Refresh prices in the app", 16, 94, 11, muted);
        text(canvas, p, updated, 16, h-13, 10, muted);
        RemoteViews views = new RemoteViews(c.getPackageName(), R.layout.widget_gold_price);
        views.setImageViewBitmap(R.id.gold_widget_art, bitmap);
        views.setContentDescription(R.id.gold_widget_art, title + ": " + (price > 0 ? String.format(Locale.US, "%.2f JOD per gram. ", price) : "Price unavailable. ") + updated);
        Intent intent = new Intent(c, MainActivity.class).setAction(Intent.ACTION_MAIN)
            .putExtra(PocketExpensesWidgetProvider.EXTRA_ACTION, "home")
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        views.setOnClickPendingIntent(R.id.gold_widget_art, PendingIntent.getActivity(c, 725, intent, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE));
        m.updateAppWidget(id, views);
    }
}
