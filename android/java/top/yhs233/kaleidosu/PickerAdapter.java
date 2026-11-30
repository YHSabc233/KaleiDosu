package top.yhs233.kaleidosu;

import android.content.Context;
import android.graphics.Color;
import android.graphics.drawable.GradientDrawable;
import android.view.LayoutInflater;
import android.view.View;
import android.view.ViewGroup;
import android.widget.BaseAdapter;
import android.widget.FrameLayout;
import android.widget.TextView;

import java.io.File;
import java.util.List;

/**
 * 应用内 .osz 选择器的自定义行适配器。
 * 纯 framework 实现，不依赖 AndroidX / AppCompat。
 */
public class PickerAdapter extends BaseAdapter {

    public static final int UP = 0;
    public static final int FOLDER = 1;
    public static final int MAP = 2;

    public static class Entry {
        public final File file;
        public final int type;
        public final String name;
        public final String sub;
        public final String size;

        public Entry(File file, int type, String name, String sub, String size) {
            this.file = file;
            this.type = type;
            this.name = name;
            this.sub = sub == null ? "" : sub;
            this.size = size == null ? "" : size;
        }
    }

    private final Context ctx;
    private final List<Entry> items;

    public PickerAdapter(Context ctx, List<Entry> items) {
        this.ctx = ctx;
        this.items = items;
    }

    @Override
    public int getCount() {
        return items.size();
    }

    @Override
    public Object getItem(int position) {
        return items.get(position);
    }

    @Override
    public long getItemId(int position) {
        return position;
    }

    private int dp(int v) {
        return Math.round(v * ctx.getResources().getDisplayMetrics().density);
    }

    @Override
    public View getView(int position, View convertView, ViewGroup parent) {
        View v = convertView;
        if (v == null) {
            v = LayoutInflater.from(ctx).inflate(R.layout.osz_picker_row, parent, false);
        }
        Entry e = items.get(position);

        TextView icon = (TextView) v.findViewById(R.id.pkRowIcon);
        FrameLayout box = (FrameLayout) v.findViewById(R.id.pkRowIconBox);
        TextView name = (TextView) v.findViewById(R.id.pkRowName);
        TextView sub = (TextView) v.findViewById(R.id.pkRowSub);
        TextView size = (TextView) v.findViewById(R.id.pkRowSize);
        TextView arrow = (TextView) v.findViewById(R.id.pkRowArrow);

        int fg;
        int bg;
        int stroke;
        if (e.type == UP) {
            icon.setText("↑");
            fg = Color.parseColor("#FF66AA");
            bg = Color.parseColor("#20FF66AA");
            stroke = Color.parseColor("#3AFF66AA");
        } else if (e.type == FOLDER) {
            icon.setText("▣");
            fg = Color.parseColor("#8BB2F7");
            bg = Color.parseColor("#148BB2F7");
            stroke = Color.parseColor("#2A8BB2F7");
        } else {
            icon.setText("♫");
            fg = Color.parseColor("#FF66AA");
            bg = Color.parseColor("#1FFF66AA");
            stroke = Color.parseColor("#3AFF66AA");
        }
        icon.setTextColor(fg);

        GradientDrawable gd = new GradientDrawable();
        gd.setShape(GradientDrawable.RECTANGLE);
        gd.setCornerRadius(dp(6));
        gd.setColor(bg);
        gd.setStroke(dp(1), stroke);
        box.setBackgroundDrawable(gd);

        name.setText(e.name);
        sub.setText(e.sub);
        if (e.size.length() > 0) {
            size.setText(e.size);
            size.setVisibility(View.VISIBLE);
        } else {
            size.setVisibility(View.GONE);
        }
        arrow.setVisibility(e.type == FOLDER ? View.VISIBLE : View.GONE);

        return v;
    }
}
