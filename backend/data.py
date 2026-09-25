"""
Generates synthetic ("dummy") credit/financial data standing in for
Amex test data, and computes a risk score for each user using a
weighted-sum formula based on standard credit risk factors
(payment history, utilization, credit history length, credit mix,
new inquiries).

Formula: (FICO score calculation)
risk_score_raw = 0.35 * payment_history_score
               + 0.30 * utilization_score
               + 0.15 * history_length_score
               + 0.10 * credit_mix_score
               + 0.10 * inquiries_score

risk_score = 300 + risk_score_raw * (850 - 300)



"""

import numpy as np
import pandas as pd

np.random.seed(42)

N_USERS = 75


def generate_dummy_data(n=N_USERS):
    data = {
        "user_id": [f"user_{i:03d}" for i in range(1, n + 1)], # synthetic ID
        "account_age_months": np.random.randint(3, 180, size=n), # age of the account in months
        "credit_limit": np.random.choice(
            [500, 1000, 2000, 3000, 5000, 7500, 10000], size=n # credit limit options
            #students will have a smaller credit limit options because they are just starting their credit history
            # higher credit limit can positively impact credit score because it doesn't allow major fluctuations to affect the score as dramatically 
            # closing card = negatively impacts credit score
            # if you close a card, the credit limit is decreasing

        ),
        # include more parameters to account for more variation
        # work on voice visualization 
        # set up mobile screens
        # final outcome with more parameters and cleaner visualization
        # different types of risk scores that code logic calculates
        # phone UI (visualization / screen record a video of the user interacting with the app) # maybe real time ?? 

        # consider the demographics of the customer (late teens to late twenties, countries, income ?)
        # how many accounts they have
        # current standing of the accounts of customers
        "current_balance": None,  # filled below, depends on limit (current balance on the account)
        "on_time_payments": np.random.randint(0, 60, size=n), # number of payments made on time
        "late_payments": np.random.randint(0, 10, size=n), # number of late payments
        "num_open_accounts": np.random.randint(1, 8, size=n), # number of open credit accounts
        "hard_inquiries_last_12mo": np.random.randint(0, 6, size=n), # number of hard inquiries in the last 12 months
        "avg_monthly_spend": np.random.randint(50, 1500, size=n), # average monthly spending on the account
        "annual_fee": np.random.choice([0, 0, 0, 95, 150, 250, 550], size=n), # annual fee for the account
        "apr": np.round(np.random.uniform(14.99, 29.99, size=n), 2), # annual percentage rate for the account
        "rewards_rate": np.random.choice([1, 1.5, 2, 2.5, 3], size=n), # rewards rate for the account    
    }

    df = pd.DataFrame(data)

    # current_balance as a random fraction of credit_limit (drives utilization)
    df["current_balance"] = (
        df["credit_limit"] * np.random.uniform(0.0, 1.1, size=n)
    ).round(2)

    return df


def normalize(series, invert=False): # Scale a series to 0-1. If invert=True, higher raw value -> lower score.
    """Scale a series to 0-1. If invert=True, higher raw value -> lower score."""
    min_v, max_v = series.min(), series.max()
    if max_v == min_v:
        norm = pd.Series([0.5] * len(series), index=series.index)
    else:
        norm = (series - min_v) / (max_v - min_v)
    return 1 - norm if invert else norm


def compute_risk_score(df): # Compute a risk score for each user based on various credit factors
    df = df.copy()

    # 1. Payment history score: fraction of payments that were on time
    total_payments = df["on_time_payments"] + df["late_payments"]
    df["payment_history_score"] = np.where(
        total_payments > 0, df["on_time_payments"] / total_payments, 0.5
    )

    # 2. Utilization ratio: balance / limit, capped at 1.0, then inverted
    #    (lower utilization = better)
    df["utilization_ratio"] = (df["current_balance"] / df["credit_limit"]).clip(
        0, 1.5
    )
    df["utilization_score"] = 1 - df["utilization_ratio"].clip(0, 1)

    # 3. Credit history length: normalized account age
    df["history_length_score"] = normalize(df["account_age_months"])

    # 4. Credit mix: normalized number of open accounts
    df["credit_mix_score"] = normalize(df["num_open_accounts"])

    # 5. New credit inquiries: normalized and inverted
    #    (more recent inquiries = worse)
    df["inquiries_score"] = normalize(
        df["hard_inquiries_last_12mo"], invert=True
    )

    # Weighted sum -> mirrors public FICO factor weighting
    weights = {
        "payment_history_score": 0.35,
        "utilization_score": 0.30,
        "history_length_score": 0.15,
        "credit_mix_score": 0.10,
        "inquiries_score": 0.10,
    }

    df["risk_score_raw"] = sum(
        df[col] * w for col, w in weights.items()
    )

    # Scale into a familiar 300-850 credit-score-like range
    df["risk_score"] = (300 + df["risk_score_raw"] * (850 - 300)).round(0)

    return df, weights


if __name__ == "__main__":
    raw_df = generate_dummy_data()
    scored_df = compute_risk_score(raw_df)[0]

    raw_df.to_csv("dummy_amex_data.csv", index=False)
    scored_df.to_csv("dummy_amex_data_with_risk_scores.csv", index=False)

    print("Sample rows with computed risk score:\n")
    cols_to_show = [
        "user_id",
        "account_age_months",
        "current_balance",
        "credit_limit",
        "utilization_ratio",
        "on_time_payments",
        "late_payments",
        "hard_inquiries_last_12mo",
        "risk_score",
    ]
    print(scored_df[cols_to_show].head(20).to_string(index=False))