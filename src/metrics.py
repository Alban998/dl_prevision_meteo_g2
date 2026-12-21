"""Métriques communes d'évaluation."""

import numpy as np
from sklearn.metrics import mean_absolute_error, mean_squared_error, r2_score


def regression_metrics(actuals, predictions):
    return {
        "mae": mean_absolute_error(actuals, predictions),
        "rmse": np.sqrt(mean_squared_error(actuals, predictions)),
        "r2": r2_score(actuals, predictions),
    }
