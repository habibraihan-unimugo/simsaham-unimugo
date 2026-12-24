import type {
  IChartApiBase,
  IPrimitivePaneRenderer,
  IPrimitivePaneView,
  ISeriesApi,
  ISeriesPrimitive,
  Logical,
  SeriesAttachedParameter,
  SeriesType,
  Time,
  UTCTimestamp,
} from "lightweight-charts";
import type { Candle } from "@/lib/types";

type Target = Parameters<IPrimitivePaneRenderer["draw"]>[0];

/**
 * Sumbu high/low candle yang lebih tebal dari bawaan Lightweight Charts (selalu 1 piksel), agar
 * terbaca seperti gambar buku ajar. Digambar di bawah badan candle; lebarnya mengikuti jarak candle.
 */
export class CandleWicks implements ISeriesPrimitive<Time> {
  private candles: readonly Candle[] = [];
  private color = "#000";
  private chart: IChartApiBase<Time> | null = null;
  private series: ISeriesApi<SeriesType, Time> | null = null;
  private request: (() => void) | null = null;
  private readonly view: IPrimitivePaneView = {
    zOrder: () => "bottom",
    renderer: () => ({ draw: (target: Target) => this.draw(target) }),
  };

  constructor(private readonly toTime: (epoch: number) => UTCTimestamp) {}

  attached({ chart, series, requestUpdate }: SeriesAttachedParameter<Time>) {
    this.chart = chart;
    this.series = series;
    this.request = requestUpdate;
  }

  detached() {
    this.chart = null;
    this.series = null;
    this.request = null;
  }

  paneViews() {
    return [this.view];
  }

  /** Array yang sama dengan data seri candle; indeksnya sama dengan indeks logis sumbu waktu. */
  setCandles(candles: readonly Candle[]) {
    this.candles = candles;
    this.request?.();
  }

  setColor(color: string) {
    this.color = color;
    this.request?.();
  }

  private draw(target: Target) {
    const { chart, series, candles } = this;
    if (!chart || !series || !candles.length) return;
    const scale = chart.timeScale();
    const range = scale.getVisibleLogicalRange();
    if (!range) return;
    const from = Math.max(0, Math.floor(range.from) - 1);
    const to = Math.min(candles.length - 1, Math.ceil(range.to) + 1);
    const a = scale.logicalToCoordinate(from as Logical);
    const b = scale.logicalToCoordinate((from + 1) as Logical);
    const spacing = a != null && b != null ? Math.abs(b - a) : 6;
    // Sekitar seperenam lebar candle, 1 sampai 4 piksel.
    const width = Math.min(4, Math.max(1, Math.round(spacing * 0.16)));

    target.useBitmapCoordinateSpace(({ context, horizontalPixelRatio: h, verticalPixelRatio: v }) => {
      const w = Math.max(1, Math.round(width * h));
      context.fillStyle = this.color;
      for (let i = from; i <= to; i++) {
        const c = candles[i]!;
        const x = scale.timeToCoordinate(this.toTime(c[0]));
        const top = series.priceToCoordinate(c[2]);
        const bottom = series.priceToCoordinate(c[3]);
        if (x == null || top == null || bottom == null) continue;
        const y = Math.round(top * v);
        context.fillRect(Math.round(x * h) - Math.floor(w / 2), y, w, Math.max(Math.round(bottom * v) - y, Math.round(v)));
      }
    });
  }
}
