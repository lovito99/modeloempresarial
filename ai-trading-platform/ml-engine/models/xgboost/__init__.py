from xgboost import XGBClassifier


def build(trees, depth):
    return XGBClassifier(n_estimators=trees, max_depth=depth, learning_rate=.08, n_jobs=1, random_state=7)
