import numpy as np
from preprocessing.labels import CLASSES


def vote(models, x):
    scores = {name: model.predict_proba(x) for name, model in models.items()}
    return scores, np.mean(list(scores.values()), axis=0)


def signal(row, threshold=0):
    index = int(row.argmax())
    return dict(side=CLASSES[index] if row[index] >= threshold else "HOLD",
                confidence=round(float(row[index])*100, 1))
