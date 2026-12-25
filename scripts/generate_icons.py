"""Generate crisp 192x192 and 512x512 PNG PWA icons matching icon.svg."""
from pathlib import Path
import matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt
from matplotlib.patches import FancyBboxPatch

ICON_DIR = Path(__file__).resolve().parent.parent / "src" / "icons"


def render_icon(size_px: int, out_path: Path) -> None:
    dpi = 128
    fig = plt.figure(figsize=(size_px / dpi, size_px / dpi), dpi=dpi)
    ax = fig.add_axes([0, 0, 1, 1])
    ax.set_xlim(0, 512)
    ax.set_ylim(0, 512)
    ax.set_aspect("equal")
    ax.axis("off")

    bg = FancyBboxPatch(
        (0, 0),
        512,
        512,
        boxstyle="round,pad=0,rounding_size=88",
        facecolor="#13294b",
        edgecolor="none",
    )
    ax.add_patch(bg)

    # Axes
    ax.plot([76, 436], [120, 120], color="#64748b", linewidth=3.0 * size_px / 512, solid_capstyle="round")
    ax.plot([76, 76], [120, 404], color="#64748b", linewidth=3.0 * size_px / 512, solid_capstyle="round")

    # Stacked selectivity bars (y is bottom-up in matplotlib)
    bars = [
        (116, 170, 58, 18),
        (226, 134, 88, 24),
        (336, 94, 118, 34),
    ]
    w = 60
    for x, h_meoh, h_co, h_ch4 in bars:
        y0 = 124
        ax.add_patch(FancyBboxPatch((x, y0), w, h_meoh, boxstyle="round,pad=0,rounding_size=5", facecolor="#2563eb", edgecolor="none"))
        ax.add_patch(FancyBboxPatch((x, y0 + h_meoh), w, h_co, boxstyle="round,pad=0,rounding_size=3", facecolor="#dc2626", edgecolor="none"))
        ax.add_patch(FancyBboxPatch((x, y0 + h_meoh + h_co), w, h_ch4, boxstyle="round,pad=0,rounding_size=3", facecolor="#f59e0b", edgecolor="none"))

    # Conversion curve
    xs = [146, 256, 366]
    ys = [186, 274, 364]
    ax.plot(xs, ys, color="#f8fafc", linewidth=7.0 * size_px / 512, solid_capstyle="round", solid_joinstyle="round", zorder=5)
    ax.scatter(xs, ys, s=(26 * size_px / 512) ** 2, facecolor="#13294b", edgecolor="#f8fafc", linewidth=4.0 * size_px / 512, zorder=6)

    ax.text(
        256,
        56,
        "GC LIVE",
        color="#e2e8f0",
        fontsize=28 * size_px / 512,
        fontweight="bold",
        ha="center",
        va="center",
        family="DejaVu Sans",
    )

    fig.savefig(out_path, dpi=dpi, transparent=True)
    plt.close(fig)


if __name__ == "__main__":
    ICON_DIR.mkdir(parents=True, exist_ok=True)
    render_icon(192, ICON_DIR / "icon-192.png")
    render_icon(512, ICON_DIR / "icon-512.png")
    print("Generated icon-192.png and icon-512.png in", ICON_DIR)
