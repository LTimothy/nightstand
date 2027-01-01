# HeartPy (adapted copy)

The code in this folder is adapted from HeartPy, a heart rate analysis toolkit
by Paul van Gent.

- **Where it's used.** In the biometrics pipeline's default heart rate, HRV and
  breathing rate estimates from the piezo signal
  (`stream/biometric_processor.py`). The older standalone path in
  `vitals/calculations.py` uses it too; the newer estimators in `vitals2/`
  don't.
- **How it got here.** It came with the original
  [throwaway31265/free-sleep](https://github.com/throwaway31265/free-sleep)
  project, which kept only the modules the pipeline needs and adapted them to
  its own types in `biometrics/data_types.py`. This folder matches that copy.
- **What differs.** Because it is trimmed, it does not accept every parameter
  the PyPI package does. The ones `vitals/calculations.py` passes are checked
  by `biometrics/__tests__/test_vitals_calculations.py`.

## License

The code comes from HeartPy 1.2.7, which its author released under the MIT
License
([license change](https://github.com/paulvangentcom/heartrate_analysis_python/commit/490227f090e4e06b861d30bf04a38730849fd8a5)).
The license text is in [LICENSE-HeartPy.txt](LICENSE-HeartPy.txt). The PyPI
page for 1.2.7 still says GPL, but the license file in the author's
repository for that version is MIT.

## Original author

**Paul van Gent**

- [HeartPy on PyPI](https://pypi.org/project/heartpy/)
- [GitHub repository](https://github.com/paulvangentcom/heartrate_analysis_python)
- [Heart Rate Analysis for Human Factors: Development and Validation of an Open-Source Toolkit for Noisy Naturalistic Heart Rate Data](https://www.researchgate.net/publication/325967542_Heart_Rate_Analysis_for_Human_Factors_Development_and_Validation_of_an_Open_Source_Toolkit_for_Noisy_Naturalistic_Heart_Rate_Data)
- [Analysing Noisy Driver Physiology in Real-Time Using Off-the-Shelf Sensors: Heart Rate Analysis Software from the Taking the Fast Lane Project](https://www.researchgate.net/publication/328654252_Analysing_Noisy_Driver_Physiology_Real-Time_Using_Off-the-Shelf_Sensors_Heart_Rate_Analysis_Software_from_the_Taking_the_Fast_Lane_Project?channel=doi&linkId=5bdab2c84585150b2b959d13&showFulltext=true)
