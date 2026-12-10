from __future__ import annotations

import torch
from torch import nn


class ResidualBlock(nn.Module):
    def __init__(self, channels: int) -> None:
        super().__init__()
        groups = min(8, channels)
        self.layers = nn.Sequential(
            nn.GroupNorm(groups, channels),
            nn.SiLU(),
            nn.Conv2d(channels, channels, 3, padding=1),
            nn.GroupNorm(groups, channels),
            nn.SiLU(),
            nn.Conv2d(channels, channels, 3, padding=1),
        )

    def forward(self, inputs: torch.Tensor) -> torch.Tensor:
        return inputs + self.layers(inputs)


class OceanResidualNet(nn.Module):
    def __init__(self, dynamic_channels: int = 8, static_channels: int = 0, width: int = 32) -> None:
        super().__init__()
        self.dynamic_channels = dynamic_channels
        self.static_channels = static_channels
        input_channels = dynamic_channels * 2 + static_channels + 1
        self.stem = nn.Conv2d(input_channels, width, 5, padding=2)
        self.encoder = nn.Sequential(ResidualBlock(width), nn.Conv2d(width, width * 2, 4, stride=2, padding=1))
        self.bottleneck = nn.Sequential(ResidualBlock(width * 2), ResidualBlock(width * 2))
        self.decoder = nn.ConvTranspose2d(width * 2, width, 4, stride=2, padding=1)
        self.fusion = nn.Sequential(nn.Conv2d(width * 2, width, 3, padding=1), ResidualBlock(width))
        self.output = nn.Conv2d(width, dynamic_channels, 3, padding=1)
        nn.init.zeros_(self.output.weight)
        nn.init.zeros_(self.output.bias)

    def residual(self, inputs: torch.Tensor) -> torch.Tensor:
        skip = self.stem(inputs)
        encoded = self.encoder(skip)
        decoded = self.decoder(self.bottleneck(encoded))
        return self.output(self.fusion(torch.cat((decoded, skip), dim=1)))

    def forward(self, inputs: torch.Tensor) -> tuple[torch.Tensor, torch.Tensor]:
        dynamic = inputs[:, :self.dynamic_channels]
        wet_mask = inputs[:, self.dynamic_channels:self.dynamic_channels * 2]
        raw_residual = self.residual(inputs)
        return dynamic + raw_residual * wet_mask, raw_residual
