"""Render standalone figures from verified historical evaluation records."""

import argparse
import json
import sys
from importlib.metadata import version
from pathlib import Path

import pandas as pd

from app.modules.market.observations import DataError, stable_json

from .train import digest, verify_run


def render_plots(run: Path) -> Path:
    verify_run(run)
    # Plotting is optional and is independent of model selection and scoring.
    import matplotlib

    matplotlib.use("Agg")

    from matplotlib import dates as mdates
    from matplotlib import pyplot as plt
    from matplotlib.ticker import StrMethodFormatter

    data = pd.read_csv(run / "holdout_predictions.csv", parse_dates=["target_date", "origin_date"])
    selection = json.loads((run / "selection.json").read_bytes())["selections"]
    labels = {(row["series"]["series_id"], row["horizon_days"]): row for row in selection}
    output = run / "plots"
    output.mkdir(exist_ok=True)
    files = {}
    for series_id, rows in data.groupby("series_id", sort=True):
        groups = list(rows.groupby("horizon_days", sort=True))
        identity = labels[(series_id, int(groups[0][0]))]["series"]
        fig, subplots = plt.subplots(len(groups), figsize=(11.4, 2.25 * len(groups) + 1.45), squeeze=False)
        fig.patch.set_facecolor("#f8fafc")
        fig.subplots_adjust(top=.80, bottom=.105, left=.115, right=.967, hspace=.80)
        fig.text(.115, .955, f"{identity['market'].title()}  ·  {identity['commodity'].title()}",
                 ha="left", va="top", fontsize=19, weight="bold", color="#172433")
        fig.text(.115, .902, f"{identity['district'].title()}, {identity['state'].title()}  |  "
                 f"{identity['variety'].title()} / {identity['grade'].upper()}",
                 ha="left", va="top", fontsize=11, color="#3c5265")
        for axis, (horizon, panel) in zip(subplots.flat, groups, strict=True):
            item = labels[(series_id, int(horizon))]
            axis.set_title(f"{horizon}-day horizon  ·  {item['selected'].replace('_', ' ')}  ·  {len(panel)} targets",
                           fontweight="bold", loc="left", fontsize=11, color="#172433", pad=8)
            axis.set_facecolor("#ffffff")
            axis.plot(panel["target_date"], panel["actual"], color="#173850", linewidth=1.65, marker="o",
                      markersize=2.4, label="Observed modal price", zorder=4)
            axis.plot(panel["target_date"], panel["selected"], color="#087158", linewidth=1.45, linestyle="--",
                      label="Selected forecaster", zorder=3)
            if item["selected"] != item["reference_baseline"]:
                axis.plot(panel["target_date"], panel["reference_baseline"], color="#976034", linewidth=1.15,
                          linestyle=":", label="Reference baseline", zorder=2)
            if "lower" in panel and panel["lower"].notna().all():
                axis.fill_between(panel["target_date"], panel["lower"], panel["upper"], color="#8dcbb3", alpha=.34,
                                  label="Nominal 80% band", zorder=1)
            locator = mdates.AutoDateLocator(minticks=3, maxticks=7)
            axis.xaxis.set_major_locator(locator)
            axis.xaxis.set_major_formatter(mdates.ConciseDateFormatter(locator))
            axis.yaxis.set_major_formatter(StrMethodFormatter("{x:,.0f}"))
            axis.set_ylabel("INR / quintal")
            axis.grid(axis="y", color="#e1e7ed", linewidth=.65)
            axis.spines[["top", "right"]].set_visible(False)
            axis.spines[["bottom", "left"]].set_color("#9cabb7")
            axis.tick_params(colors="#425466", labelsize=9)
            axis.legend(loc="upper right", bbox_to_anchor=(1, -.21), borderaxespad=0, frameon=False, ncol=4,
                        alignment="right", fontsize=8.5)
        fig.text(.115, .024, "Historical holdout · Target dates shown only when a price was reported.",
                 fontsize=9.5, color="#3c5265")
        path = output / f"{series_id}.png"
        fig.savefig(path, dpi=175, facecolor=fig.get_facecolor())
        plt.close(fig)
        files[path.name] = {"sha256": digest(path), "bytes": path.stat().st_size}
    (output / "manifest.json").write_bytes(stable_json({
        "predictions_sha256": digest(run / "holdout_predictions.csv"), "matplotlib": version("matplotlib"), "files": files,
    }))
    return output


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("run", type=Path)
    args = parser.parse_args()
    try:
        print(render_plots(args.run))
        return 0
    except (ImportError, OSError, DataError, ValueError, KeyError) as error:
        print(f"Plot generation failed. {type(error).__name__}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
