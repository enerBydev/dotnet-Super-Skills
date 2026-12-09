---
title: ML.NET
skill: dotnet-ai
tech:
  - ml-dotnet
versions:
  - "10.0"
  - "11.0"
last_verified: "2026-12-08"
sources:
  - https://learn.microsoft.com/dotnet/machine-learning/mldotnet-api
  - https://learn.microsoft.com/dotnet/machine-learning/how-to-guides/load-data-ml-net
  - https://learn.microsoft.com/dotnet/machine-learning/how-to-guides/prepare-data-ml-net
  - https://learn.microsoft.com/dotnet/machine-learning/how-to-guides/train-machine-learning-model-ml-net
  - https://learn.microsoft.com/dotnet/machine-learning/how-to-guides/train-machine-learning-model-cross-validation-ml-net
  - https://learn.microsoft.com/dotnet/machine-learning/how-to-guides/machine-learning-model-predictions-ml-net
  - https://learn.microsoft.com/dotnet/machine-learning/how-to-guides/serve-model-web-api-ml-net
  - https://learn.microsoft.com/dotnet/machine-learning/how-to-guides/save-load-machine-learning-models-ml-net
  - https://learn.microsoft.com/dotnet/machine-learning/automate-training-with-model-builder
  - https://learn.microsoft.com/dotnet/machine-learning/reference/ml-net-cli-reference
  - https://learn.microsoft.com/dotnet/machine-learning/tutorials/object-detection-onnx
license: CC-BY-4.0
---

# ML.NET

> Distilled from the official documentation with attribution (CC BY 4.0).

## Mental model

`MLContext` is the entry point (like `DbContext` in EF Core): it exposes
*catalogs* that are factories for data loading, transforms, trainers and model
operations. The pipeline is an `IEstimator<ITransformer>`: you build it, call
`Fit(IDataView)` to train, and get an `ITransformer` that produces predictions
with `Transform(IDataView)`.

| Task | Catalog |
| --- | --- |
| Load/save data | `mlContext.Data` |
| Preprocess | `mlContext.Transforms` |
| Binary / multiclass / regression | `mlContext.BinaryClassification`, `MulticlassClassification`, `Regression` |
| Anomaly detection, clustering, ranking, recommendation, forecasting, time series | matching catalog |
| Save/load/use model | `mlContext.Model` |

`IDataView` is the data abstraction: rows and named, typed columns with a
schema, evaluated **lazily** (loaded and operated only when training,
evaluating or predicting). `data.Preview()` is for debugging only - it
degrades performance and must not be used in production.

## Load data

```csharp
MLContext mlContext = new MLContext();

// File (CSV/TSV): separatorChar is tab by default
IDataView data = mlContext.Data.LoadFromTextFile<HousingData>(
    "my-data-file.csv", separatorChar: ',', hasHeader: true);

// Multiple files with the same schema
IDataView many = mlContext.Data.LoadFromTextFile<HousingData>("Data/*", separatorChar: ',');

// In-memory collection (assumes the IEnumerable is thread-safe)
IDataView inMemory = mlContext.Data.LoadFromEnumerable(housingData);
```

- `TextLoader` + `textLoader.Load(paths...)` loads several directories when
  wildcards are not allowed.
- Databases: `mlContext.Data.CreateDatabaseLoader<T>()` + `DatabaseSource`.
  Reference the ADO.NET provider (for SQL Server, `Microsoft.Data.SqlClient`).
  Convert numeric columns to `Real`/`Single` in the SQL command - ML.NET
  algorithms expect floats.
- Images: model the image path/bytes + label in a class and load them as an
  in-memory collection; `Microsoft.ML.ImageAnalytics` provides the image
  transforms for the pipeline.

### Data model attributes

```csharp
public class HousingData
{
    [LoadColumn(0)] public float Size { get; set; }

    [LoadColumn(1, 3)]
    [VectorType(3)] public float[] HistoricalPrices { get; set; }

    [LoadColumn(4)]
    [ColumnName("Label")] public float CurrentPrice { get; set; }
}
```

`LoadColumn` is required only when loading from a file. `ColumnName` renames a
column for the pipeline; `VectorType` declares a fixed-size vector.

## Split: train / test

```csharp
DataOperationsCatalog.TrainTestData split =
    mlContext.Data.TrainTestSplit(data, testFraction: 0.2);
IDataView trainData = split.TrainSet;
IDataView testData = split.TestSet;
```

`testFraction: 0.2` holds out 20% for evaluation. Splitting detects the two
classic failures: **overfitting** (great on train, poor on test) and
**underfitting** (poor on both).

## Prepare

```csharp
IEstimator<ITransformer> prep =
    mlContext.Transforms.Concatenate("Features", "Size", "HistoricalPrices")
        .Append(mlContext.Transforms.NormalizeMinMax("Features"))
        .Append(mlContext.Transforms.Text.FeaturizeText("Description"))
        .Append(mlContext.Transforms.ReplaceMissingValues("Price",
            replacementMode: MissingValueReplacingEstimator.ReplacementMode.Mean));
```

- Algorithms expect a single float vector named `Features` and a label named
  `Label` by default; `Concatenate` builds the vector.
- Categorical data: `MapValueToKey` / `MapKeyToValue` (round-trip dictionary),
  `OneHotEncoding`, or `Hash`.
- Text: `FeaturizeText` (normalize, tokenize, stop words, n-grams, norm) or the
  individual transforms for finer control.
- Normalizers (`NormalizeMinMax`, `NormalizeBinning`, ...) put columns in the
  same range; filters such as `FilterRowsByColumn` are `IDataView` operations,
  not estimators, so they cannot go inside the pipeline.

## Train and evaluate

```csharp
var pipeline = prep
    .AppendCacheCheckpoint(mlContext)   // cache before the trainer
    .Append(mlContext.Regression.Trainers.Sdca());

ITransformer model = pipeline.Fit(trainData);

// The model contains prep + trainer: Transform applies the same preprocessing.
IDataView predictions = model.Transform(testData);
RegressionMetrics metrics = mlContext.Regression.Evaluate(predictions);
double r2 = metrics.RSquared;
double rmse = metrics.RootMeanSquaredError;
```

- `AppendCacheCheckpoint` is recommended before trainers when the dataset fits
  in memory: trainers may iterate over the data several times.
- `Evaluate` is task-specific: `Regression.Evaluate` returns
  `RegressionMetrics`, classification returns accuracy/AUC/F1, etc. It
  compares the label column against the produced `Score` column.
- Metrics are a guide: with tiny datasets R² can fall outside 0-1.

## Cross-validation

```csharp
IEstimator<ITransformer> sdca = mlContext.Regression.Trainers.Sdca();

var cvResults = mlContext.Regression.CrossValidate(
    transformedData, sdca, numberOfFolds: 5);

IEnumerable<double> rSquared = cvResults.Select(fold => fold.Metrics.RSquared);

ITransformer topModel = cvResults
    .OrderByDescending(fold => fold.Metrics.RSquared)
    .First().Model;
```

`CrossValidate` partitions the data into folds, trains a model per fold,
evaluates it on the held-out partition, and returns
`CrossValidationResult<TMetrics>` with `Model` and `Metrics`. It works for every
ML.NET task except Anomaly Detection. It is more robust than a single
train/test split, especially with small datasets.

## Save and load

```csharp
// Save: transformer + the schema it expects as input
mlContext.Model.Save(model, trainData.Schema, "model.zip");

// Load
DataViewSchema schema;
ITransformer loaded = mlContext.Model.Load("model.zip", out schema);

// Remote storage: load from a Stream
async Task<ITransformer> LoadRemoteAsync(string url, CancellationToken ct)
{
    using HttpClient client = new();
    Stream stream = await client.GetStreamAsync(url, ct);
    return mlContext.Model.Load(stream, out _);
}
```

Only load models from trusted sources - loading an untrusted model is a
security risk. Save the whole pipeline (prep + trainer) so scoring applies the
same transforms; split pipelines are only useful to inspect parameters.

## Predict

```csharp
// Single prediction
PredictionEngine<HousingData, HousingPrediction> engine =
    mlContext.Model.CreatePredictionEngine<HousingData, HousingPrediction>(loaded);
HousingPrediction prediction = engine.Predict(input);

// Batch prediction over an IDataView
IDataView scored = loaded.Transform(newData);
float[] scores = scored.GetColumn<float>("Score").ToArray();
```

`PredictionEngine` is **not thread-safe** and should not be created per request.
In web apps register `PredictionEnginePool<TSrc, TDst>` (package
`Microsoft.Extensions.ML`) in DI: it pools engines and is the supported
alternative to ad-hoc engine creation.

```csharp
builder.Services.AddPredictionEnginePool<ModelInput, ModelOutput>()
    .FromFile(modelName: "SentimentAnalysisModel",
              filePath: "sentiment_model.zip",
              watchForChanges: true);

// Remotely stored model: poll instead of watching the file system
builder.Services.AddPredictionEnginePool<ModelInput, ModelOutput>()
    .FromUri(modelName: "SentimentAnalysisModel",
             uri: "https://.../sentiment_model.zip",
             period: TimeSpan.FromMinutes(1));
```

`watchForChanges: true` starts a `FileSystemWatcher` and reloads the model
without restarting the app; `FromUri` polls (default every 5 minutes).

The prediction output class maps model columns with attributes:

```csharp
class HousingPrediction
{
    [ColumnName("Score")] public float PredictedPrice { get; set; }
}
```

## AutoML

AutoML explores trainers and hyperparameters for you. Two entry points:

- **Model Builder** (Visual Studio extension): pick a scenario (data
  classification, value prediction, recommendation, forecasting, image
  classification, object detection, text classification), provide a dataset,
  and it trains with AutoML. It writes `Model.consumption.cs` (input/output
  schemas + `Predict`), `Model.training.cs` (the chosen pipeline, reusable for
  retraining) and `Model.zip`.
- **ML.NET CLI**:

  ```console
  mlnet regression --dataset "cars.csv" --label-col price --train-time 600
  mlnet classification --dataset "customer-feedback.tsv" --label-col Sentiment
  ```

  `--train-time` is the maximum exploration time in seconds (default 30
  minutes); `--cache auto|on|off` controls in-memory training data. The CLI
  generates the model zip, scoring code and training code.

The docs mark ML.NET CLI and ML.NET AutoML as **preview**: the generated code is
the deliverable, not a stable API surface.

## ONNX

### Consume an ONNX model

Reference `Microsoft.ML.OnnxTransformer` (and `Microsoft.ML.OnnxRuntime`):

```csharp
OnnxScoringEstimator estimator =
    mlContext.Transforms.ApplyOnnxModel("./onnx_model.onnx");
```

`ApplyOnnxModel` also accepts input/output column names when they do not match
the model's tensors:

```csharp
var pipeline = mlContext.Transforms
    .LoadImages(outputColumnName: "image", imageFolder: "", inputColumnName: nameof(ImageNetData.ImagePath))
    .Append(mlContext.Transforms.ResizeImages("image", imageWidth: 416, imageHeight: 416, inputColumnName: "image"))
    .Append(mlContext.Transforms.ExtractPixels("image"))
    .Append(mlContext.Transforms.ApplyOnnxModel(
        modelFile: modelLocation,
        outputColumnNames: new[] { "grid" },
        inputColumnNames: new[] { "image" }));

var model = pipeline.Fit(mlContext.Data.LoadFromEnumerable(new List<ImageNetData>()));
```

Image pipelines additionally need `Microsoft.ML.ImageAnalytics`. Inspect the
tensor names/dimensions with a tool such as Netron. Only apply models from
trusted sources.

### Export an ML.NET model to ONNX

Reference `Microsoft.ML.OnnxConverter`:

```csharp
using FileStream stream = File.Create("./onnx_model.onnx");
mlContext.Model.ConvertToOnnx(trainedModel, trainingData, stream);
```

Not every trainer and transformer is exportable to ONNX - check the transforms
and algorithm guides for the supported set.

## Pitfalls

- Forgetting `Features`/`Label` conventions: the trainer silently uses the
  default columns if you do not pass `featureColumnName`/`labelColumnName`.
- Calling `.Fit()` on the whole dataset and evaluating on the same data.
- Saving only the trainer instead of the full pipeline, then scoring raw data
  without the preprocessing transforms.
- Sharing one `PredictionEngine` across requests.
- Loading `.zip`/`.onnx` models from untrusted sources.

## Sources

- Microsoft Learn: [What is ML.NET and how does it work?](https://learn.microsoft.com/dotnet/machine-learning/mldotnet-api)
- Microsoft Learn: [Load data from files and other sources](https://learn.microsoft.com/dotnet/machine-learning/how-to-guides/load-data-ml-net)
- Microsoft Learn: [Prepare data for building a model](https://learn.microsoft.com/dotnet/machine-learning/how-to-guides/prepare-data-ml-net)
- Microsoft Learn: [Train and evaluate a model](https://learn.microsoft.com/dotnet/machine-learning/how-to-guides/train-machine-learning-model-ml-net)
- Microsoft Learn: [Train a model using cross validation](https://learn.microsoft.com/dotnet/machine-learning/how-to-guides/train-machine-learning-model-cross-validation-ml-net)
- Microsoft Learn: [Make predictions with a trained model](https://learn.microsoft.com/dotnet/machine-learning/how-to-guides/machine-learning-model-predictions-ml-net)
- Microsoft Learn: [Deploy a model in an ASP.NET Core Web API](https://learn.microsoft.com/dotnet/machine-learning/how-to-guides/serve-model-web-api-ml-net)
- Microsoft Learn: [Save and load trained models](https://learn.microsoft.com/dotnet/machine-learning/how-to-guides/save-load-machine-learning-models-ml-net)
- Microsoft Learn: [What is Model Builder?](https://learn.microsoft.com/dotnet/machine-learning/automate-training-with-model-builder)
- Microsoft Learn: [ML.NET CLI command reference](https://learn.microsoft.com/dotnet/machine-learning/reference/ml-net-cli-reference)
- Microsoft Learn: [Detect objects using an ONNX model](https://learn.microsoft.com/dotnet/machine-learning/tutorials/object-detection-onnx)
