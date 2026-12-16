from lightgbm import LGBMClassifier


def build(trees, depth):
    return LGBMClassifier(n_estimators=trees, max_depth=depth, num_leaves=min(31, 2**depth),
                          learning_rate=.06, verbosity=-1, n_jobs=1, random_state=7)
