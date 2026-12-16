import os
from datetime import datetime, timedelta
import numpy as np
import pandas as pd
from flask import Flask, request, jsonify
from flask_cors import CORS
from sklearn.linear_model import Ridge
from sklearn.preprocessing import StandardScaler
from sklearn.pipeline import Pipeline
from sklearn.metrics import r2_score, mean_absolute_error
from dotenv import load_dotenv

load_dotenv()

app = Flask(__name__)
CORS(app)

MIN_TRAINING_DAYS = 5

FEATURE_LABELS = {
    "study_hours": "Daily Study Hours",
    "sleep_hours": "Sleep Duration (hrs)",
    "workout_minutes": "Workout Minutes",
    "reading_minutes": "Reading Minutes",
    "screen_time_hours": "Screen Time (hrs)",
    "habit_completion_rate": "Habit Completion Rate (%)",
    "day_of_week": "Day of Week Pattern"
}


@app.route("/health", methods=["GET"])
def health():
    return jsonify({"status": "ok", "service": "HabitLens Scikit-learn ML Engine"})


@app.route("/predict", methods=["POST"])
def predict():
    payload = request.get_json(silent=True) or {}
    records = payload.get("records", [])

    if not isinstance(records, list) or len(records) < MIN_TRAINING_DAYS:
        return jsonify({
            "success": True,
            "sufficient_data": False,
            "min_required_days": MIN_TRAINING_DAYS,
            "current_days": len(records) if isinstance(records, list) else 0,
            "message": (
                f"Insufficient historical data for reliable ML regression. "
                f"Logged {len(records)} day(s); at least {MIN_TRAINING_DAYS} days of metrics are required "
                f"to train the Scikit-learn Ridge Regression model without overfitting."
            ),
            "forecasts": [],
            "feature_importance": []
        })

    df = pd.DataFrame(records)
    numeric_cols = [
        "study_hours",
        "sleep_hours",
        "workout_minutes",
        "reading_minutes",
        "screen_time_hours",
        "habits_completed_count",
        "habits_total_count",
        "productivity_score"
    ]
    for col in numeric_cols:
        df[col] = pd.to_numeric(df.get(col, 0), errors="coerce").fillna(0.0)

    df["log_date_dt"] = pd.to_datetime(df["log_date"], errors="coerce")
    df = df.dropna(subset=["log_date_dt"]).sort_values("log_date_dt").reset_index(drop=True)

    if len(df) < MIN_TRAINING_DAYS:
        return jsonify({
            "success": True,
            "sufficient_data": False,
            "min_required_days": MIN_TRAINING_DAYS,
            "current_days": len(df),
            "message": f"At least {MIN_TRAINING_DAYS} valid dated records are required to train the model.",
            "forecasts": [],
            "feature_importance": []
        })

    # Feature engineering
    df["habit_completion_rate"] = np.where(
        df["habits_total_count"] > 0,
        (df["habits_completed_count"] / df["habits_total_count"]) * 100.0,
        0.0
    )
    df["day_of_week"] = df["log_date_dt"].dt.dayofweek.astype(float)

    feature_cols = [
        "study_hours",
        "sleep_hours",
        "workout_minutes",
        "reading_minutes",
        "screen_time_hours",
        "habit_completion_rate",
        "day_of_week"
    ]

    X = df[feature_cols].values
    y = df["productivity_score"].values

    # Check variance in target
    if np.std(y) < 1e-6:
        baseline = float(np.mean(y))
        last_date = df["log_date_dt"].iloc[-1]
        forecasts = []
        for step in range(1, 8):
            future_dt = last_date + timedelta(days=step)
            forecasts.append({
                "target_date": future_dt.strftime("%Y-%m-%d"),
                "predicted_score": round(baseline, 1)
            })
        return jsonify({
            "success": True,
            "sufficient_data": True,
            "model_info": {
                "algorithm": "RidgeRegression (Constant Target Baseline)",
                "training_samples": int(len(df)),
                "r2_score": 0.0,
                "mae_score": 0.0,
                "note": "All logged scores are identical so far; log varied days for richer regression weights."
            },
            "forecasts": forecasts,
            "feature_importance": [],
            "in_sample_comparison": [
                {
                    "date": row["log_date_dt"].strftime("%Y-%m-%d"),
                    "actual": round(float(row["productivity_score"]), 1),
                    "predicted": round(baseline, 1)
                }
                for _, row in df.tail(14).iterrows()
            ]
        })

    model = Pipeline([
        ("scaler", StandardScaler()),
        ("regressor", Ridge(alpha=1.5, random_state=42))
    ])
    model.fit(X, y)

    y_pred_train = np.clip(model.predict(X), 0, 100)
    r2 = float(r2_score(y, y_pred_train))
    mae = float(mean_absolute_error(y, y_pred_train))

    # Standardized coefficients show relative influence on productivity
    coefs = model.named_steps["regressor"].coef_
    total_abs = float(np.sum(np.abs(coefs))) or 1.0
    feature_importance = []
    for idx, col in enumerate(feature_cols):
        coef_val = float(coefs[idx])
        rel_pct = round((abs(coef_val) / total_abs) * 100.0, 1)
        feature_importance.append({
            "feature": col,
            "label": FEATURE_LABELS[col],
            "coefficient": round(coef_val, 3),
            "impact_pct": rel_pct,
            "direction": "positive" if coef_val >= 0 else "negative"
        })
    feature_importance.sort(key=lambda item: item["impact_pct"], reverse=True)

    # Rolling 7-day baseline + day-of-week adjustment for next 7 days
    recent_window = df.tail(min(7, len(df)))
    base_features = {
        "study_hours": float(recent_window["study_hours"].mean()),
        "sleep_hours": float(recent_window["sleep_hours"].mean()),
        "workout_minutes": float(recent_window["workout_minutes"].mean()),
        "reading_minutes": float(recent_window["reading_minutes"].mean()),
        "screen_time_hours": float(recent_window["screen_time_hours"].mean()),
        "habit_completion_rate": float(recent_window["habit_completion_rate"].mean()),
    }

    last_date = df["log_date_dt"].iloc[-1]
    forecasts = []
    for step in range(1, 8):
        future_dt = last_date + timedelta(days=step)
        dow = float(future_dt.weekday())
        # Blend weekday-specific average when available with 7-day rolling mean
        same_dow = df[df["day_of_week"] == dow]
        row_vec = []
        for col in feature_cols:
            if col == "day_of_week":
                row_vec.append(dow)
            elif len(same_dow) >= 2:
                blended = 0.6 * base_features[col] + 0.4 * float(same_dow[col].mean())
                row_vec.append(blended)
            else:
                row_vec.append(base_features[col])

        pred_val = float(np.clip(model.predict(np.array([row_vec]))[0], 0, 100))
        forecasts.append({
            "target_date": future_dt.strftime("%Y-%m-%d"),
            "predicted_score": round(pred_val, 1)
        })

    in_sample = []
    recent_df = df.tail(14)
    recent_preds = np.clip(model.predict(recent_df[feature_cols].values), 0, 100)
    for (_, row), pred_s in zip(recent_df.iterrows(), recent_preds):
        in_sample.append({
            "date": row["log_date_dt"].strftime("%Y-%m-%d"),
            "actual": round(float(row["productivity_score"]), 1),
            "predicted": round(float(pred_s), 1)
        })

    confidence_note = (
        "Early-stage model (<14 days logged). Predictions improve in reliability as you log more days."
        if len(df) < 14
        else "Trained on >=14 days of personal historical behavior records."
    )

    return jsonify({
        "success": True,
        "sufficient_data": True,
        "model_info": {
            "algorithm": "Scikit-learn StandardScaler + Ridge Regression",
            "training_samples": int(len(df)),
            "r2_score": round(r2, 3),
            "mae_score": round(mae, 2),
            "note": confidence_note
        },
        "forecasts": forecasts,
        "feature_importance": feature_importance,
        "in_sample_comparison": in_sample
    })


if __name__ == "__main__":
    port = int(os.getenv("ML_PORT", "5001"))
    app.run(host="0.0.0.0", port=port, debug=False)
