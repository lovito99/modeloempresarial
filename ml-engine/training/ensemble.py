from models import xgboost, lightgbm, random_forest

BUILDERS = {"XGBoost": xgboost, "LightGBM": lightgbm, "Random Forest": random_forest}


def fit(x, y, config):
    return {name: model.build(config.trees, config.depth).fit(x, y)
            for name, model in BUILDERS.items() if name in config.enabled}
