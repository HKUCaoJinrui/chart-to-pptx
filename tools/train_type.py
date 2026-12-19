"""Optional training recipe for ChartThaw's small, local text reader.
Uses only synthetic samples from type_samples.py. Requires PyTorch and NumPy.
"""

import argparse
import base64
import json
from pathlib import Path
from time import monotonic
import numpy as np
import torch
from torch import nn
from type_samples import ALPHABET, DIGITS, WIDE


class Reader(nn.Module):
    def __init__(self, alphabet):
        super().__init__()
        blocks = []
        for a, b in [(1, 8), (8, 16), (16, 24), (24, 32)]:
            blocks.append(
                nn.Sequential(
                    nn.Conv2d(a, b, 3, padding=1, bias=False),
                    nn.BatchNorm2d(b),
                    nn.ReLU(),
                    nn.MaxPool2d((2, 2 if a == 1 else 1)),
                )
            )
        self.conv = nn.Sequential(*blocks)
        self.gru = nn.GRU(32, 40, batch_first=True, bidirectional=True)
        self.alphabet = alphabet
        self.fc = nn.Linear(80, len(alphabet))

    def forward(self, x):
        v = self.conv(x).squeeze(2).transpose(1, 2)
        h, _ = self.gru(v)
        return self.fc(h)


def emit(net, out):
    chunks = []

    def push(array):
        x = array.detach().cpu().numpy().astype("float32")
        if x.ndim == 1:
            chunks.append(x.astype("<f4").tobytes())
        else:
            hi = np.maximum(1e-7, np.max(abs(x), axis=tuple(range(1, x.ndim)))) / 127
            vals = np.rint(x.reshape(len(x), -1) / hi[:, None])
            chunks.extend([hi.astype("<f4").tobytes(), vals.astype(np.int8).tobytes()])

    for blk in net.conv:
        conv, bn = blk[:2]
        slope = bn.weight / (bn.running_var + bn.eps).sqrt()
        push((conv.weight * slope[:, None, None, None]).permute(0, 2, 3, 1))
        push(bn.bias - slope * bn.running_mean)
    for side in ["", "_reverse"]:
        for k in ["weight_ih", "weight_hh", "bias_ih", "bias_hh"]:
            push(getattr(net.gru, k + "_l0" + side))
    push(net.fc.weight)
    push(net.fc.bias)
    code = base64.b64encode(b"".join(chunks)).decode()
    js = "// ChartThaw text reader. Trained on synthetic glyphs with tools/train_type.py.\n"
    js += "export const typeAlphabet = " + json.dumps(net.alphabet) + ";\n"
    js += "export const typeWeights = '" + code + "';\n"
    if net.alphabet == WIDE:
        js = (
            js.replace("typeAlphabet", "wideAlphabet")
            .replace("typeWeights", "wideWeights")
            .replace("train_type.py", "train_type.py --wide")
        )
    elif net.alphabet == DIGITS:
        js = (
            js.replace("typeAlphabet", "digitAlphabet")
            .replace("typeWeights", "digitWeights")
            .replace("train_type.py", "train_type.py --numeric")
        )
    out.write_text(js, "utf8", newline="\n")


def main():
    p = argparse.ArgumentParser()
    p.add_argument("samples", type=Path)
    p.add_argument("out", type=Path)
    p.add_argument("--epochs", type=int, default=12)
    p.add_argument("--batch", type=int, default=192)
    p.add_argument("--device", default="cuda" if torch.cuda.is_available() else "cpu")
    modes = p.add_mutually_exclusive_group()
    modes.add_argument("--numeric", action="store_true")
    modes.add_argument(
        "--wide",
        action="store_true",
        help="Second text reader with more fonts and punctuation.",
    )
    args = p.parse_args()
    if args.out.exists():
        p.error("Choose a new file for the fitted weights.")
    torch.set_num_threads(3)
    torch.manual_seed(31202)
    torch.backends.cudnn.allow_tf32 = True
    torch.set_float32_matmul_precision("high")
    net = Reader(DIGITS if args.numeric else WIDE if args.wide else ALPHABET).to(
        args.device
    )
    print(
        "parameters", sum(w.numel() for w in net.parameters()), args.device, flush=True
    )
    paths = sorted(args.samples.glob("*.npz"))
    n = len(paths) * 640
    if args.batch < 1 or args.epochs < 1 or n < 1920 + args.batch:
        p.error(
            "Provide enough examples for at least one complete batch plus 1,920 validation examples."
        )
    x = torch.empty((n, 16, 160), device=args.device, dtype=torch.uint8)
    y = torch.empty((n, 16), device=args.device, dtype=torch.int32)
    sz = torch.empty((n,), device=args.device, dtype=torch.int32)
    for i, f in enumerate(paths):
        with np.load(f) as item:
            for run, k in zip([x, y, sz], ["images", "labels", "sizes"]):
                run[i * 640 : (i + 1) * 640].copy_(torch.from_numpy(item[k]))
    x = x[:, None]
    v = 1920
    m = len(x) - v
    b = args.batch
    loss_fn = nn.CTCLoss(blank=0, zero_infinity=True)
    opt = torch.optim.AdamW(net.parameters(), lr=0.003, weight_decay=0.0002)
    sched = torch.optim.lr_scheduler.OneCycleLR(
        opt,
        max_lr=0.003,
        epochs=args.epochs,
        steps_per_epoch=m // b,
        pct_start=0.12,
        div_factor=3,
        final_div_factor=20,
    )
    lengths = torch.full((b,), 80, dtype=torch.int32)
    best = 0
    begin = monotonic()
    for epoch in range(args.epochs):
        net.train()
        order = torch.randperm(m, device=args.device)
        total = 0
        for j, ids in enumerate(order[: m // b * b].view(-1, b)):
            f = x[ids].float() / 255
            f = (
                (f * torch.empty((b, 1, 1, 1), device=args.device).uniform_(0.80, 1.17))
                + torch.randn_like(f)
                * torch.rand((b, 1, 1, 1), device=args.device)
                * 0.07
            ).clamp(0, 1)
            opt.zero_grad(set_to_none=True)
            logits = net(f)
            loss = loss_fn(
                logits.log_softmax(2).transpose(0, 1), y[ids], lengths, sz[ids].cpu()
            )
            loss.backward()
            nn.utils.clip_grad_norm_(net.parameters(), 3.0)
            opt.step()
            sched.step()
            total += loss.detach()
            if (j + 1) % 400 == 0:
                print(
                    epoch + 1,
                    j + 1,
                    round(total.item() / (j + 1), 4),
                    round(monotonic() - begin, 1),
                    flush=True,
                )
        net.eval()
        with torch.no_grad():
            pred = (
                torch.cat([net(xx.float() / 255).argmax(2) for xx in x[-v:].split(b)])
                .cpu()
                .numpy()
            )
        exact = digits = ntot = 0
        for seq, label, size in zip(pred, y[-v:].cpu().numpy(), sz[-v:].cpu().numpy()):
            decoded = [
                t for j, t in enumerate(seq) if t and (j == 0 or seq[j - 1] != t)
            ]
            ok = decoded == label[:size].tolist()
            exact += ok
            if all(1 <= t <= 15 for t in label[:size]):
                digits += ok
                ntot += 1
        print(
            epoch + 1,
            "synthetic validation",
            exact,
            "/",
            v,
            "numeric",
            digits,
            "/",
            ntot,
            "elapsed",
            round(monotonic() - begin, 1),
            flush=True,
        )
        if exact + digits > best:
            best = exact + digits
            emit(net, args.out)


if __name__ == "__main__":
    main()
