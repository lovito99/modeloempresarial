from sklearn.ensemble import RandomForestClassifier


def build(trees, depth):
    return RandomForestClassifier(n_estimators=trees, max_depth=depth+2, min_samples_leaf=5,
                                  random_state=7, n_jobs=1)
